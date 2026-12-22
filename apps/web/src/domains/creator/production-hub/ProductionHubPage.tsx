import "../studio-shell/creator-workflow-surfaces.css";
import { ChevronDown, Globe2, Network, RefreshCw } from "lucide-react";
import { Suspense, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { ProductionProjectHeader } from "./ProductionProjectHeader";
import { ProductionProjectNav } from "./ProductionProjectNav";
import { ProductionPlanningGuide } from "./ProductionPlanningGuide";
import { ProductionRoleTransitionBanner } from "./ProductionReviewDeepLinkBanners";
import { ProductionSampleJourneyGuide } from "./ProductionSampleJourneyGuide";
import { ProductionSessionStatus } from "./ProductionSessionStatus";
import { ProductionSurfaceHeader } from "./ProductionSurfaceHeader";
import { currentEpisodeStage, deriveEpisodeStageStates, selectStepperEpisode } from "./production-episode-stage";
import { productionDemoAdapter } from "./production-demo-adapter";
import type { ProductionProjectSurface } from "./production-project-surfaces";
import type { RoleTransitionSummary } from "./production-role-transition-model";
import { usePreferredRoleLens } from "./use-preferred-role-lens";
import { useProductionProjectSession } from "./use-production-project-session";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { LAYOUT_TOKENS } from "@/shared/components/layout/layout-tokens";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { SitePageArt } from "@/domains/legal/public/site-page-art";
import { getActiveI18nLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ProductionProjectLoading } from "./ProductionProjectLoading";
import { ProductionProjectSignIn } from "./ProductionProjectSignIn";
import { ProductionSampleBadge } from "./production-ui";
import type { ProductionSurfaceProps as SurfaceProps } from "./production-surface-props";

export type { ProductionProjectSurface } from "./production-project-surfaces";

const OverviewSurface = lazyRetry(() => import("./ProductionOverviewSurface").then((module) => ({ default: module.ProductionOverviewSurface })), "ProductionOverviewSurface");
const BoardSurface = lazyRetry(() => import("./ProductionBoardSurface").then((module) => ({ default: module.ProductionBoardSurface })), "ProductionBoardSurface");
const ProductionPlanningSurface = lazyRetry(() => import("./ProductionPlanningSurface").then((module) => ({ default: module.ProductionPlanningSurface })), "ProductionPlanningSurface");
const ProductionEpisodeOperationsWorkspace = lazyRetry(() => import("./ProductionEpisodeOperationsWorkspace").then((module) => ({ default: module.ProductionEpisodeOperationsWorkspace })), "ProductionEpisodeOperationsWorkspace");
const ProductionManuscriptWorkspace = lazyRetry(() => import("./ProductionManuscriptWorkspace").then((module) => ({ default: module.ProductionManuscriptWorkspace })), "ProductionManuscriptWorkspace");
const ProductionScheduleWorkspace = lazyRetry(() => import("./ProductionScheduleWorkspace").then((module) => ({ default: module.ProductionScheduleWorkspace })), "ProductionScheduleWorkspace");
const ProductionOperationsControlWorkspace = lazyRetry(() => import("./ProductionOperationsControlWorkspace").then((module) => ({ default: module.ProductionOperationsControlWorkspace })), "ProductionOperationsControlWorkspace");
const ProductionRiskWorkspace = lazyRetry(() => import("./ProductionRiskWorkspace").then((module) => ({ default: module.ProductionRiskWorkspace })), "ProductionRiskWorkspace");
const ProductionHandoffSurface = lazyRetry(() => import("./ProductionHandoffSurface").then((module) => ({ default: module.ProductionHandoffSurface })), "ProductionHandoffSurface");
const ProductionReviewSurface = lazyRetry(() => import("./ProductionReviewSurface").then((module) => ({ default: module.ProductionReviewSurface })), "ProductionReviewSurface");
const ProductionActivityWorkspace = lazyRetry(() => import("./ProductionActivityWorkspace").then((module) => ({ default: module.ProductionActivityWorkspace })), "ProductionActivityWorkspace");
const ProductionProcurementSurface = lazyRetry(() => import("./ProductionCommercialSurfaces").then((module) => ({ default: module.ProductionProcurementSurface })), "ProductionProcurementSurface");
const ProductionRightsSurface = lazyRetry(() => import("./ProductionCommercialSurfaces").then((module) => ({ default: module.ProductionRightsSurface })), "ProductionRightsSurface");
const ProductionTeamSurface = lazyRetry(() => import("./ProductionTeamSurface").then((module) => ({ default: module.ProductionTeamSurface })), "ProductionTeamSurface");
const ProductionOverviewCoverStage = lazyRetry(() => import("./ProductionOverviewCoverStage").then((module) => ({ default: module.ProductionOverviewCoverStage })), "ProductionOverviewCoverStage");
const EpisodeRoomPage = lazyRetry(() => import("./ProductionEpisodeRoomPage").then((module) => ({ default: module.ProductionEpisodeRoomPage })), "ProductionEpisodeRoomPage");
const StudioDivisionOsHub = lazyRetry(() => import("./role-division/StudioDivisionOsHub").then((module) => ({ default: module.StudioDivisionOsHub })), "StudioDivisionOsHub");
const StudioGlobalMmorpgPlazaPanel = lazyRetry(() => import("../global-plaza-physics/StudioGlobalMmorpgPlazaPanel").then((module) => ({ default: module.StudioGlobalMmorpgPlazaPanel })), "StudioGlobalMmorpgPlazaPanel");

export function ProductionEpisodeRoomPage() {
  return <Suspense fallback={<ProductionProjectLoading />}><EpisodeRoomPage /></Suspense>;
}

function viewerAssignmentIdsFor(aggregate: ProductionProjectAggregate, userId: string | null): readonly string[] {
  if (!userId) return [];
  const partyIds = new Set(aggregate.parties.filter((party) => party.accountUserId === userId).map((party) => party.id));
  return aggregate.assignments.filter((assignment) => partyIds.has(assignment.partyId)).map((assignment) => assignment.id);
}

function ControlSurfaceWithRiskWorkspace({
  aggregate,
  executeStrict,
  canEdit,
  canManage,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly executeStrict: SurfaceProps["executeStrict"];
  readonly canEdit: boolean;
  readonly canManage: boolean;
}) {
  const bt = useBilingual("ProductionProjectPage");
  const [riskOpen, setRiskOpen] = useState(false);
  return (
    <div className="space-y-4">
      <ProductionOperationsControlWorkspace
        aggregate={aggregate}
        execute={executeStrict}
        canEdit={canEdit}
        canManage={canManage}
      />
      <details
        data-testid="production-risk-workspace-disclosure"
        className="group/risk-workspace rounded-2xl border border-line bg-panel"
        onToggle={(event) => {
          if (event.currentTarget.open) setRiskOpen(true);
        }}
      >
        <summary
          onClick={() => setRiskOpen(true)}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
        >
          <span className="min-w-0 [word-break:keep-all]">
            {bt("위험 신호 · 대응 매트릭스 작업대", "Risk signals · Response matrix workspace")}
          </span>
          <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/risk-workspace:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        {riskOpen ? (
          <div className="border-t border-line p-3 sm:p-4">
            <Suspense fallback={<ProductionProjectLoading />}>
              <ProductionRiskWorkspace
                aggregate={aggregate}
                execute={executeStrict}
                canEdit={canEdit}
                canManage={canManage}
              />
            </Suspense>
          </div>
        ) : null}
      </details>
    </div>
  );
}

function SurfaceContent({
  surface,
  roleTransition,
  onDismissRoleTransition,
  ...props
}: SurfaceProps & {
  readonly surface: ProductionProjectSurface;
  readonly roleTransition?: RoleTransitionSummary | null;
  readonly onDismissRoleTransition?: () => void;
}) {
  const { aggregate, access, execute, executeStrict, roleLens, isDemo } = props;
  switch (surface) {
    case "overview": return <OverviewSurface {...props} />;
    case "planning": return <ProductionPlanningSurface aggregate={aggregate} execute={execute} executeStrict={executeStrict} canEdit={access.edit} />;
    case "episodes": return <ProductionEpisodeOperationsWorkspace aggregate={aggregate} execute={execute} canEdit={access.edit}
      roleLens={roleLens} viewerAssignmentIds={props.viewerAssignmentIds} />;
    case "manuscripts": return <ProductionManuscriptWorkspace aggregate={aggregate} canEdit={access.edit} isDemo={isDemo} execute={execute} />;
    case "production": return <BoardSurface {...props} />;
    case "schedule": return <ProductionScheduleWorkspace aggregate={aggregate} execute={execute} canEdit={access.edit} />;
    case "control": return <ControlSurfaceWithRiskWorkspace aggregate={aggregate} executeStrict={executeStrict} canEdit={access.edit} canManage={access.manage} />;
    case "handoff": return <ProductionHandoffSurface aggregate={aggregate} roleLens={roleLens} execute={executeStrict} canEdit={access.edit}
      isDemo={isDemo} refresh={isDemo ? undefined : props.refresh} hasUnconfirmedCommand={props.hasUnconfirmedCommand} />;
    case "review": return <ProductionReviewSurface aggregate={aggregate} execute={executeStrict} canEdit={access.edit} canReview={access.comment || access.edit} canManage={access.manage} refresh={props.refresh} roleLens={roleLens} isDemo={isDemo} roleTransition={roleTransition} onDismissRoleTransition={onDismissRoleTransition} />;
    case "activity": return <ProductionActivityWorkspace aggregate={aggregate} viewerUserId={props.viewerUserId} viewerAssignmentIds={props.viewerAssignmentIds} versionActivityEnabled={!isDemo} />;
    case "procurement": return <ProductionProcurementSurface aggregate={aggregate} />;
    case "rights": return <ProductionRightsSurface aggregate={aggregate} />;
    case "settings": return <ProductionTeamSurface aggregate={aggregate} access={access} execute={execute} executeStrict={executeStrict}
      refresh={props.refresh} hasUnconfirmedCommand={props.hasUnconfirmedCommand} isDemo={isDemo} />;
  }
}

function ProjectError({ message, refreshing, onRefresh }: { readonly message: string; readonly refreshing: boolean; readonly onRefresh: () => void }) {
  const bt = useBilingual("ProductionProjectPage");
  return (
    <div data-route-error="production-project" className="min-h-dvh bg-canvas p-6 text-fg">
      <div role="alert" className="mx-auto max-w-4xl rounded-2xl border border-bad/30 bg-bad/10 p-6">
        <div className="grid items-center gap-6 sm:grid-cols-[minmax(0,1fr)_15rem]">
          <div>
            <h1 className="font-semibold [word-break:keep-all]">{bt("프로젝트를 열 수 없어요", "Can't open this project")}</h1>
            <p className="mt-2 text-sm text-fg-2">{message}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={refreshing} onClick={onRefresh} className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5" })}>
                <RefreshCw className="size-4" aria-hidden="true" />
                {bt("다시 불러오기", "Retry")}
              </button>
              <Link className={buttonClass({ variant: "outline", className: "min-h-11" })} to="/production">{bt("연재 관리", "Manage series")}</Link>
              <Link className={buttonClass({ variant: "ghost", className: "min-h-11" })} to="/production/projects/sample-project/overview">{bt("샘플 프로젝트 보기", "Open the sample project")}</Link>
            </div>
          </div>
          <SitePageArt
            kind="recovery"
            caption={bt("회차 일정·원고 검수 협업 아틀리에 일러스트", "Episode schedule and review atelier illustration")}
          />
        </div>
      </div>
    </div>
  );
}

export function ProductionProjectPage({ surface }: { readonly surface: ProductionProjectSurface }) {
  const params = useParams<{ projectId: string }>();
  const projectId = params.projectId;
  const isSampleAlias = projectId === "sample";
  const effectiveProjectId = isSampleAlias ? "sample-project" : projectId;
  const actorId = useApp((state) => state.userId);
  const { ready: authReady } = useSession();
  const project = useProductionProjectSession(effectiveProjectId, actorId, productionDemoAdapter, { authReady });
  const [roleLens, setRoleLens] = usePreferredRoleLens("producer");
  const [divisionOsOpen, setDivisionOsOpen] = useState(false);
  const [globalPlazaOpen, setGlobalPlazaOpen] = useState(false);
  const bt = useBilingual("ProductionProjectPage");

  if (!projectId) return <Navigate to="/production" replace />;
  if (isSampleAlias) return <Navigate to={`/production/projects/sample-project/${surface}`} replace />;
  if (project.loading) return <ProductionProjectLoading />;
  if (project.requiresSignIn) return <ProductionProjectSignIn />;
  if (project.error || !project.aggregate) {
    return (
      <ProjectError
        message={project.error ?? bt("프로젝트 데이터가 없어요.", "No project data.")}
        refreshing={project.refreshing}
        onRefresh={() => void project.refresh()}
      />
    );
  }

  const aggregate = project.aggregate;
  const currentStageId = currentEpisodeStage(
    deriveEpisodeStageStates(selectStepperEpisode(aggregate.episodes, aggregate.episodePlans)?.episode),
  )?.id ?? null;
  return (
    <div
      data-creator-workflow="production-project"
      data-spectrum-domain="collab"
      data-route-ready="production-project"
      className="min-h-dvh bg-canvas text-fg"
    >
      <ProductionProjectHeader aggregate={aggregate} access={project.access} roleLens={roleLens} onRoleLensChange={setRoleLens} saveState={project.saveState} isDemo={project.isDemo} />
      <div className={cn("mx-auto grid grid-cols-1 lg:grid-cols-[13.5rem_minmax(0,1fr)]", LAYOUT_TOKENS.width.app)}>
        <ProductionProjectNav projectId={aggregate.projectId} surface={surface} currentStageId={currentStageId} />
        <div className="min-w-0 p-4 sm:p-6">
          {!project.isDemo ? <ProductionSessionStatus revision={aggregate.revision} refreshing={project.refreshing} saving={project.saveState === "saving"} onRefresh={project.refresh} /> : null}
          {surface !== "review" && project.roleTransition ? (
            <ProductionRoleTransitionBanner
              transition={project.roleTransition}
              onDismiss={project.dismissRoleTransition}
              className="mb-4"
            />
          ) : null}
          {project.notice ? (
            <div className={cn("mb-4 rounded-xl border px-3 py-2 text-xs", project.saveState === "error" ? "border-bad/30 bg-bad/10 text-fg" : "border-good/30 bg-good/10 text-fg")} role="status">
              <p>{project.notice}</p>
              {project.saveState !== "error" && project.confirmedTaskOutputReviewPath ? (
                <Link to={project.confirmedTaskOutputReviewPath} className={buttonClass({ variant: "outline", size: "sm", className: "mt-2 min-h-11" })}>
                  {bt("이 제출본 검수 열기", "Open this submission for review")}
                </Link>
              ) : null}
            </div>
          ) : null}
          {surface === "overview" && aggregate.coverImageUrl ? (
            <div className="mb-4">
              <Suspense fallback={<ProductionProjectLoading />}><ProductionOverviewCoverStage aggregate={aggregate} /></Suspense>
            </div>
          ) : null}
          {project.isDemo ? <ProductionSampleJourneyGuide location={surface} /> : null}
          <SurfaceTelemetryAudioHud
            className="mb-4"
            testId="production-hub-telemetry-hud"
            audioButtonTestId="production-hub-telemetry-audio-btn"
            locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
            title={bt("연재 프로젝트 운영 분포", "Production project operations mix")}
            summaryBadge={project.isDemo ? bt("샘플 워크스페이스", "Sample project") : `Rev ${aggregate.revision}`}
            segments={[
              { id: "episodes", label: bt("회차", "Episodes"), value: aggregate.episodes?.length ?? 0, tone: "accent" },
              { id: "parties", label: bt("참여자", "Parties"), value: aggregate.parties?.length ?? 0, tone: "good" },
              { id: "assignments", label: bt("배정 공정", "Assignments"), value: aggregate.assignments?.length ?? 0, tone: "cool" },
            ]}
          />
          <ProductionSurfaceHeader aggregate={aggregate} surface={surface} />
          <Suspense fallback={<ProductionProjectLoading />}>
          <SurfaceContent
            surface={surface}
            aggregate={aggregate}
            access={project.access}
            roleLens={roleLens}
            roleTransition={project.roleTransition}
            onDismissRoleTransition={project.dismissRoleTransition}
            execute={project.execute}
            executeStrict={project.executeStrict}
            refresh={project.refresh}
            hasUnconfirmedCommand={project.hasUnconfirmedCommand}
            isDemo={project.isDemo}
            viewerAssignmentIds={viewerAssignmentIdsFor(aggregate, actorId)}
            viewerUserId={actorId}
          />
          </Suspense>
          <ProductionPlanningGuide projectId={aggregate.projectId} />
          {surface === "production" || surface === "handoff" ? (
            <section
              aria-label={bt("확장 협업 실험 모듈", "Experimental collaboration modules")}
              className="mt-6 space-y-2.5 border-t border-line pt-4"
            >
              <p className="px-1 text-xs font-semibold text-fg-3">
                {bt("확장 협업 실험실 · 필요할 때만 펼쳐 확인하세요", "Experimental collaboration labs · expand only when needed")}
              </p>
              <details
                data-testid="studio-division-os-disclosure"
                className="group/division-os rounded-2xl border border-line/80 bg-panel/70"
                aria-label={bt("분업 역할·외주 정산 작업대", "Division roles & outsource workbench")}
                onToggle={(event) => setDivisionOsOpen(event.currentTarget.open)}
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-fg-2 outline-none transition-colors hover:text-fg focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Network
                      className="size-4 shrink-0"
                      style={{ color: "var(--spectrum-pigment-collab, var(--color-accent))" }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 [word-break:keep-all]">
                      {bt("분업 역할·외주 정산 작업대", "Division roles & outsource workbench")}
                    </span>
                    <ProductionSampleBadge label={bt("예시 데이터", "Sample data")} className="shrink-0" />
                  </span>
                  <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/division-os:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                </summary>
                {divisionOsOpen ? (
                  <div className="border-t border-line p-3 sm:p-4">
                    <Suspense fallback={<ProductionProjectLoading />}>
                      <StudioDivisionOsHub aggregate={aggregate} />
                    </Suspense>
                  </div>
                ) : null}
              </details>
              <details
                data-testid="studio-global-plaza-disclosure"
                className="group/global-plaza rounded-2xl border border-line/80 bg-panel/70"
                aria-label={bt("해외 번역·협업 인력 광장 (실험용)", "Global translation & collaboration plaza (Experimental)")}
                onToggle={(event) => setGlobalPlazaOpen(event.currentTarget.open)}
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-fg-2 outline-none transition-colors hover:text-fg focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Globe2
                      className="size-4 shrink-0"
                      style={{ color: "var(--spectrum-pigment-3d, var(--color-cool, var(--color-accent)))" }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 [word-break:keep-all]">
                      {bt("해외 번역·협업 인력 광장 (실험용)", "Global translation & collaboration plaza (Experimental)")}
                    </span>
                    <ProductionSampleBadge label={bt("예시 데이터", "Sample data")} className="shrink-0" />
                  </span>
                  <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/global-plaza:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                </summary>
                {globalPlazaOpen ? (
                  <div className="border-t border-line p-3 sm:p-4">
                    <Suspense fallback={<ProductionProjectLoading />}>
                      <StudioGlobalMmorpgPlazaPanel
                        entryContext="production-hub"
                        projectId={aggregate.projectId}
                        episodeId={aggregate.episodes[0]?.id ?? "episode-12"}
                      />
                    </Suspense>
                  </div>
                ) : null}
              </details>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
