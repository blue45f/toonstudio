import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { Suspense, useCallback, useMemo, useState, type ReactNode } from "react";
import { useLocation, useParams } from "react-router-dom";

import { Container } from "@/shared/components/section";
import { ModuleOnboardingFor } from "@/shared/components/onboarding/ModuleOnboarding";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { readStudioLaunchDensity } from "../workspace/launch-mode";

import {
  resolveStudioProjectView,
  studioProjectDefaultView,
} from "../studio-project-views";
import { StudioAudiencePolicyPanel } from "./StudioAudiencePolicyPanel";
import { StudioExportPanel } from "./StudioExportPanel";
import { StudioIpOpportunityPanel } from "./StudioIpOpportunityPanel";
import { StudioLocalizationPanel, StudioReviewPanel } from "./studio-project-collaboration-panels";
import { StudioProjectArchiveSettingsPanel } from "./StudioProjectArchiveSettingsPanel";
import { StudioProjectAssistantPanel } from "./StudioProjectAssistantPanel";
import { StudioProjectMediaGuide } from "./StudioProjectMediaGuide";
import { StudioProjectDeliveryPanel } from "./StudioProjectDeliveryPanel";
import { StudioProjectDocumentsPanel } from "./StudioProjectDocumentsPanel";
import { StudioProductionCocreatorBridgePanel } from "./StudioProductionCocreatorBridgePanel";
import { StudioStaffingSourcingPanel } from "./StudioStaffingSourcingPanel";
import { StudioProjectFeatureSuitePanel } from "./StudioProjectFeatureSuitePanel";
import {
  buildProjectSectionSafeShareHref,
  downloadProjectIntegratedIntegrityCsv,
} from "./studio-project-integrated-csv";
import { studioVirtualSpaceReviewSubjectFromLocation } from "../virtual-space/studio-virtual-space-review-invitation";
import { studioReviewResolutionRequestFromLocation } from "../review/resolution/studio-review-resolution-route";
import { StudioProductionToolchainPanel } from "../toolchain/StudioProductionToolchainPanel";
import { StudioSeriesKitPanel } from "./StudioSeriesKitPanel";
import {
  StudioProjectShellPage,
  type StudioProjectSection,
} from "./StudioProjectShellPage";

const StudioCreatorIntelligencePanel = lazyRetry(async () => {
  const module = await import("../creator-intelligence/StudioCreatorIntelligencePanel");
  return { default: module.StudioCreatorIntelligencePanel };
}, "StudioCreatorIntelligencePanel");

const StudioCompatibilityReportsPanel = lazyRetry(async () => {
  const module = await import("../project-graph/StudioCompatibilityReportsPanel");
  return { default: module.StudioCompatibilityReportsPanel };
}, "StudioCompatibilityReportsPanel");

const StudioProjectGraphContextBar = lazyRetry(async () => {
  const module = await import("../project-graph/StudioProjectGraphContextBar");
  return { default: module.StudioProjectGraphContextBar };
}, "StudioProjectGraphContextBar");

const StudioProjectVersionStackPanel = lazyRetry(async () => {
  const module = await import("../project-graph/StudioProjectVersionStackPanel");
  return { default: module.StudioProjectVersionStackPanel };
}, "StudioProjectVersionStackPanel");

const StudioPinnedReviewPanel = lazyRetry(async () => {
  const module = await import("../virtual-space/StudioPinnedReviewPanel");
  return { default: module.StudioPinnedReviewPanel };
}, "StudioPinnedReviewPanel");

// 투고 패키지는 ZIP·PDF 작성 코드를 끌고 오므로 '만든 파일' 보기를 열 때만 불러온다.
const StudioSubmissionPackagePanel = lazyRetry(async () => {
  const module = await import("../publishing/submission-archive/StudioSubmissionPackagePanel");
  return { default: module.StudioSubmissionPackagePanel };
}, "StudioSubmissionPackagePanel");

// 화수 일괄 납품 패키지는 플랫폼 슬라이스·Rights BOM 증명서·ZIP 생성 코드를 포함하므로 출고 섹션에서만 지연 로드한다.
const StudioEpisodeDeliveryPackPanel = lazyRetry(async () => {
  const module = await import("../publishing/delivery-archive/StudioEpisodeDeliveryPackPanel");
  return { default: module.StudioEpisodeDeliveryPackPanel };
}, "StudioEpisodeDeliveryPackPanel");

// KAISTORY 만화 제작·다국어 검수·학습카드 워크벤치 (conti · design · editor · story 통합 표면).
const StudioKaistoryProductionWorkbench = lazyRetry(async () => {
  const module = await import("../episode-conti-composer/StudioContiProductionWorkbench");
  return { default: module.StudioKaistoryProductionWorkbench };
}, "StudioKaistoryProductionWorkbench");

// 8대 디자인 워크벤치 통합 표면.
const StudioDesignPlatformWorkbench = lazyRetry(async () => {
  const module = await import("../design-platform/StudioDesignPlatformWorkbench");
  return { default: module.StudioDesignPlatformWorkbench };
}, "StudioDesignPlatformWorkbench");

// ArtCraft 제작 앱 15종 스위트 통합 표면.
const StudioArtCraftSuiteWorkbench = lazyRetry(async () => {
  const module = await import("../artcraft-tools");
  return { default: module.StudioArtCraftSuiteWorkbench };
}, "StudioArtCraftSuiteWorkbench");

const StudioFeatureOperationsPanel = lazyRetry(async () => {
  const module = await import("./StudioFeatureOperationsPanel");
  return { default: module.StudioFeatureOperationsPanel };
}, "StudioFeatureOperationsPanel");

const StudioWebtoonProductionCompanion = lazyRetry(async () => {
  const module = await import("./StudioWebtoonProductionCompanion");
  return { default: module.StudioWebtoonProductionCompanion };
}, "StudioWebtoonProductionCompanion");

const DeadlineBatchAndGpuRouterPanel = lazyRetry(async () => {
  const module = await import("../batch-gpu-checkpoint-router/DeadlineBatchAndGpuRouterPanel");
  return { default: module.DeadlineBatchAndGpuRouterPanel };
}, "DeadlineBatchAndGpuRouterPanel");

const TransmediaProtectionGlobalPrintPanel = lazyRetry(async () => {
  const module = await import("../transmedia-c2pa-print/TransmediaProtectionGlobalPrintPanel");
  return { default: module.TransmediaProtectionGlobalPrintPanel };
}, "TransmediaProtectionGlobalPrintPanel");

const StudioProjectBeforeAfterShowcase = lazyRetry(async () => {
  const [cardModule, modelModule] = await Promise.all([
    import("../creator-promo-kit/StudioBeforeAfterShowcaseCard"),
    import("../creator-promo-kit/before-after-showcase-model"),
  ]);
  const defaultAsset = modelModule.DEFAULT_BEFORE_AFTER_SHOWCASE_PRESETS[0]!;
  return {
    default: function ProjectBeforeAfterShowcase({ projectId }: { readonly projectId: string }) {
      const asset = useMemo(
        () => ({
          ...defaultAsset,
          id: `${defaultAsset.id}-${projectId}`,
        }),
        [projectId],
      );
      return <cardModule.StudioBeforeAfterShowcaseCard asset={asset} compact />;
    },
  };
}, "StudioProjectBeforeAfterShowcase");

const StudioRoleSpecializedCockpitPanel = lazyRetry(async () => {
  const module = await import("../role-specialized-studio-cockpit/StudioRoleSpecializedCockpitPanel");
  return { default: module.StudioRoleSpecializedCockpitPanel };
}, "StudioRoleSpecializedCockpitPanel");

const StudioOrgUniverseVaultPanel = lazyRetry(async () => {
  const module = await import("../organization-asset-vault/StudioOrgUniverseVaultPanel");
  return { default: module.StudioOrgUniverseVaultPanel };
}, "StudioOrgUniverseVaultPanel");

interface ProjectIntegrityCheckSummary {
  readonly artifactId: string;
  readonly revisionCount: number;
  readonly issueCount: number;
  readonly blockerCount: number;
  readonly canRequestReview: boolean;
  readonly checkedAt: string;
}

function ProjectWorkflowIntegrityDisclosure({
  projectId,
  section,
  view,
}: {
  readonly projectId: string;
  readonly section: StudioProjectSection;
  readonly view: string;
}) {
  const bt = useBilingual("StudioProjectIntegratedPage.integrity");
  const location = useLocation();
  const [running, setRunning] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [summary, setSummary] = useState<ProjectIntegrityCheckSummary | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const runIntegrityAudit = useCallback(async () => {
    setRunning(true);
    setErrorText(null);
    try {
      const [integrityMod, graphAdapterMod, archiveMod] = await Promise.all([
        import("../workflow-automation/studio-workflow-integrity"),
        import("../platform-runtime/studio-project-graph-adapter"),
        import("../workflow-automation/studio-project-archive"),
      ]);
      const now = new Date().toISOString();
      const coordinates = {
        local: {
          sequence: 1,
          durableState: "opfs" as const,
          documentDigest: null,
          baseServerRevision: null,
          pendingServerMutations: 0,
        },
        server: null,
        review: null,
        approval: null,
        publish: null,
      };
      const migrated = archiveMod.migrateStudioProjectSnapshotV2ToArchiveV3({
        snapshot: {
          version: 2,
          savedAt: now,
          title: projectId || "Studio Project",
          description: "",
          tagsText: "",
          linkedTitleId: null,
          linkedSeriesId: null,
          linkedChallengeId: null,
          pagesList: [],
          master: undefined,
          characterBible: { version: 1, characters: [] },
          writerRoom: {} as never,
          aiProvenance: {} as never,
          comments: {} as never,
          releaseSchedule: {} as never,
          publicationAnalytics: {} as never,
          referenceBoard: {} as never,
          aiImageReferences: {} as never,
          currentPageId: "page-1",
          webtoonTheme: "classic",
          panelGutter: 24,
          publishPack: {} as never,
        },
        archiveId: `archive:${projectId || "local"}`,
        workScope: `work:${projectId || "local"}`,
        createdAt: now,
        sourceCoordinates: coordinates,
      });
      const report = integrityMod.evaluateStudioWorkflowIntegrity({
        versionCoordinates: coordinates,
        archive: migrated.archive,
      });
      const projection = graphAdapterMod.projectStudioArchiveToProjectGraph({
        archive: migrated.archive,
        coordinates,
        actorId: "studio-local-author",
        projectedAt: now,
      });
      setSummary({
        artifactId: projection.primaryArtifactId,
        revisionCount: projection.graph.revisions.length,
        issueCount: report.issues.length,
        blockerCount: report.counts.blocker,
        canRequestReview: report.canRequestReview,
        checkedAt: now,
      });
    } catch (caught) {
      setErrorText(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRunning(false);
    }
  }, [projectId]);

  return (
    <details className="rounded-2xl border border-line bg-card/85">
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]">
        {bt("작품 무결성 · 버전 그래프 진단", "Project integrity & version graph check")}
      </summary>
      <div className="space-y-3 border-t border-line p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">
            {bt(
              "로컬 아카이브 스냅샷과 프로젝트 그래프 계약을 즉시 검증해 검토·출고 전 차단 요소를 확인해요.",
              "Validate archive integrity and project graph contracts before review and export.",
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="project-integrated-copy-link"
              onClick={() => {
                const href = buildProjectSectionSafeShareHref(
                  window.location.origin,
                  location.pathname,
                  location.search,
                );
                void navigator.clipboard?.writeText?.(href);
                setCopiedLink(true);
              }}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg hover:border-accent hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {copiedLink ? bt("섹션 링크 복사됨", "Section link copied") : bt("현재 섹션 링크 복사", "Copy section link")}
            </button>
            <button
              type="button"
              data-testid="project-integrated-export-csv"
              onClick={() =>
                downloadProjectIntegratedIntegrityCsv({
                  projectId,
                  section,
                  view,
                  summary,
                })
              }
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg hover:border-accent hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {bt("무결성·단계 CSV", "Integrity & Stage CSV")}
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => void runIntegrityAudit()}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line bg-panel px-4 py-2 text-xs font-semibold text-fg hover:border-accent hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            >
              {running
                ? bt("무결성 점검 중…", "Checking integrity…")
                : bt("무결성 · 그래프 점검 실행", "Run integrity & graph check")}
            </button>
          </div>
        </div>
        {errorText ? (
          <p role="alert" className="rounded-xl border border-bad/40 bg-bad-soft/20 px-3 py-2 text-xs text-bad">
            {errorText}
          </p>
        ) : null}
        {summary ? (
          <dl className="grid gap-2 rounded-xl border border-line bg-panel/60 p-3 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-fg-3">{bt("기본 아티팩트", "Primary artifact")}</dt>
              <dd className="mt-0.5 truncate font-semibold text-fg">{summary.artifactId}</dd>
            </div>
            <div>
              <dt className="text-fg-3">{bt("리비전 수", "Revisions")}</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-fg">{summary.revisionCount}</dd>
            </div>
            <div>
              <dt className="text-fg-3">{bt("감지 항목 / 차단", "Issues / Blockers")}</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-fg">
                {summary.issueCount} / {summary.blockerCount}
              </dd>
            </div>
            <div>
              <dt className="text-fg-3">{bt("검토 요청 가능", "Review ready")}</dt>
              <dd className="mt-0.5 font-semibold text-fg">
                {summary.canRequestReview ? bt("가능", "Ready") : bt("점검 필요", "Blocked")}
              </dd>
            </div>
          </dl>
        ) : null}
      </div>
    </details>
  );
}

function SubmissionPackageFallback() {
  const bt = useBilingual("studioProjectIntegrated.submissionFallback");
  return (
    <div
      className="flex min-h-20 items-center rounded-xl border border-line bg-card/70 px-4 py-5 text-xs text-fg-3"
      role="status"
      aria-label={bt("투고 패키지 화면을 불러오는 중", "Loading the submission package panel")}
    >
      {bt("투고 패키지 화면을 준비하고 있어요.", "Preparing the submission package panel.")}
    </div>
  );
}

function EpisodeDeliveryPackFallback() {
  const bt = useBilingual("studioProjectIntegrated.deliveryPackFallback");
  return (
    <div
      className="flex min-h-20 items-center rounded-xl border border-line bg-card/70 px-4 py-5 text-xs text-fg-3"
      role="status"
      aria-label={bt("화수 납품 패키지 화면을 불러오는 중", "Loading the episode delivery pack panel")}
    >
      {bt("화수 일괄 납품 패키지를 준비하고 있어요.", "Preparing the episode delivery pack panel.")}
    </div>
  );
}

function ProjectGraphPanelFallback({ locale: _locale }: { readonly locale: "ko" | "en" }) {
  const bt = useBilingual("studioProjectIntegrated.graphFallback");
  return (
    <div
      className="flex min-h-20 items-center rounded-xl border border-line bg-card/70 px-4 py-5 text-xs text-fg-3"
      role="status"
      aria-label={bt("작품 정보를 불러오는 중", "Loading project details")}
    >
      {bt("작품 정보를 불러오고 있어요.", "Loading project details.")}
    </div>
  );
}

function localeFromLanguage(language: string): "ko" | "en" {
  return language.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
}

function decodeProjectId(projectId: string): string {
  try {
    return decodeURIComponent(projectId);
  } catch {
    return projectId;
  }
}

interface ProjectWorkflowProps {
  readonly projectId: string;
  readonly section: StudioProjectSection;
  readonly view: string;
  readonly locale: "ko" | "en";
  readonly focusedStory: boolean;
}

function SharedReview({ projectId, locale }: Pick<ProjectWorkflowProps, "projectId" | "locale">) {
  const location = useLocation();
  const pinnedSubject = useMemo(
    () => studioVirtualSpaceReviewSubjectFromLocation(projectId, location.search),
    [projectId, location.search],
  );
  const resolutionRequest = useMemo(
    () => studioReviewResolutionRequestFromLocation(projectId, location.search),
    [projectId, location.search],
  );
  return (
    <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
      <StudioPinnedReviewPanel subject={pinnedSubject} resolutionRequest={resolutionRequest} />
    </Suspense>
  );
}

/** 선택한 작업은 한 번만 렌더링한다. 회차 비교와 공통 안내는 셸이 맡는다. */
function projectPanels(props: ProjectWorkflowProps, sharedReview: boolean) {
  const { projectId, section, view, locale, focusedStory } = props;
  if (section === "review" && sharedReview) {
    return { primary: <SharedReview key={projectId} projectId={projectId} locale={locale} />, secondary: null };
  }
  const suite = <StudioProjectFeatureSuitePanel key={projectId} {...props} />;
  const isDocuments = section === "production" && view === "documents";
  const prioritizeSuite = (section === "production" && !isDocuments)
    || (section === "story" && view === "script" && !focusedStory);
  const secondary = (
    <SectionWorkflow {...props} key={projectId}>
      {prioritizeSuite ? null : suite}
    </SectionWorkflow>
  );
  if (section === "review") {
    return {
      primary: (
        <>
          {view === "versions" ? (
            <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
              <StudioProjectVersionStackPanel key={projectId} projectId={projectId} locale={locale} />
            </Suspense>
          ) : null}
          <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
            <StudioReviewPanel key={projectId} projectId={projectId} locale={locale} />
          </Suspense>
        </>
      ),
      secondary,
    };
  }
  if (section === "export") {
    return { primary: <StudioExportPanel key={projectId} projectId={projectId} locale={locale} />, secondary };
  }
  if (isDocuments) {
    return { primary: <StudioProjectDocumentsPanel key={projectId} projectId={projectId} locale={locale} />, secondary };
  }
  return { primary: prioritizeSuite ? suite : null, secondary };
}

function SectionWorkflow({
  projectId, section, view, locale, children,
}: ProjectWorkflowProps & { readonly children: ReactNode }) {
  const bt = useBilingual("StudioProjectIntegratedPage.workflow");
  useBilingualI18nRevision();
  const showDelivery = section === "export";

  const hasExportSecondaryChecks =
    section === "export" &&
    (view === "preflight" || view === "targets" || view === "packages");

  const onboardingModuleId =
    section === "story" ? "planning"
    : section === "assets" ? "stage"
    : section === "export" ? "export"
    : section === "production" && view === "documents" ? "drawing"
    : null;

  return (
    <>
      {onboardingModuleId ? <ModuleOnboardingFor moduleId={onboardingModuleId} className="mb-4" /> : null}
      {section === "export" ? (
        <Suspense fallback={<EpisodeDeliveryPackFallback />}>
          <StudioEpisodeDeliveryPackPanel key={projectId} projectId={projectId} locale={locale} />
        </Suspense>
      ) : null}
      {section === "export" && view === "packages" ? (
        <Suspense fallback={<SubmissionPackageFallback />}>
          {/* 프로젝트가 바뀌면 다시 만든다 — 작품 소개·회차 칸·고른 이미지가 다른 프로젝트로 섞이면 안 된다. */}
          <StudioSubmissionPackagePanel key={projectId} projectId={projectId} locale={locale} />
        </Suspense>
      ) : null}
      {showDelivery ? (
        <StudioProjectDeliveryPanel
          projectId={projectId}
          section={section}
          view={view}
          locale={locale}
        />
      ) : null}
      {hasExportSecondaryChecks ? (
        <details className="rounded-2xl border border-line bg-card/85">
          <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            {bt(
              "연령 등급 · 2차 저작물 · 호환성 상세 점검 펼쳐 보기 (선택)",
              "Show audience rating, IP opportunities & compatibility checks (optional)",
            )}
          </summary>
          <div className="space-y-4 border-t border-line p-3 sm:p-4">
            {view === "preflight" ? (
              <>
                <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
                  <StudioCompatibilityReportsPanel projectId={projectId} locale={locale} />
                </Suspense>
                <StudioAudiencePolicyPanel projectId={projectId} />
              </>
            ) : null}
            {view === "targets" || view === "packages" ? (
              <StudioIpOpportunityPanel projectId={projectId} />
            ) : null}
          </div>
        </details>
      ) : null}

      {section === "export" ? (
        <details className="rounded-2xl border border-line bg-card/85">
          <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]">
            {bt(
              "마감 일괄 출력 · 글로벌 출판 보호 · 전/후 홍보 카드 펼쳐 보기",
              "Deadline batch export, global print protection & before/after promo card",
            )}
          </summary>
          <div className="space-y-4 border-t border-line p-3 sm:p-4">
            <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
              <DeadlineBatchAndGpuRouterPanel episodeId={projectId} />
              <TransmediaProtectionGlobalPrintPanel />
              <StudioProjectBeforeAfterShowcase projectId={projectId} />
            </Suspense>
          </div>
        </details>
      ) : null}

      {children}
      <Suspense fallback={null}>
        <StudioFeatureOperationsPanel
          projectId={projectId}
          section={section}
          view={view}
          locale={locale}
        />
      </Suspense>
      {section === "overview" || section === "production" ? (
        <details className="rounded-2xl border border-line bg-card/85">
          <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]">
            {bt(
              "웹툰 연재 단계별 제작 도우미 펼쳐 보기",
              "Show webtoon production stage companion",
            )}
          </summary>
          <div className="border-t border-line p-3 sm:p-4">
            <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
              <StudioWebtoonProductionCompanion
                projectId={projectId}
                section={section}
                view={view}
                locale={locale}
              />
            </Suspense>
          </div>
        </details>
      ) : null}
      {section === "overview" && view === "intelligence" ? (
        <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
          <StudioCreatorIntelligencePanel projectId={projectId} locale={locale} />
        </Suspense>
      ) : null}
      {section === "production" ? (
        <>
          <StudioProductionCocreatorBridgePanel projectId={projectId} locale={locale} />
          <details className="rounded-2xl border border-line bg-card/85">
            <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]">
              {bt(
                "직군별 특화 스튜디오 콕핏 펼쳐 보기",
                "Show role-specialized studio cockpit",
              )}
            </summary>
            <div className="border-t border-line p-3 sm:p-4">
              <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
                <StudioRoleSpecializedCockpitPanel />
              </Suspense>
            </div>
          </details>
        </>
      ) : null}
      {section === "production" && (view === "board" || view === "workload") ? (
        <StudioStaffingSourcingPanel projectId={projectId} />
      ) : null}
      {section === "production" && (view === "pipeline" || view === "renders") ? (
        <details className="rounded-2xl border border-line bg-card/85">
          <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            {bt(
              "제작·검토 도구 더 보기",
              "More production and review tools",
            )}
          </summary>
          <div className="space-y-4 border-t border-line p-3 sm:p-4">
            <StudioProductionToolchainPanel projectId={projectId} view={view} />
            <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
              <StudioKaistoryProductionWorkbench projectId={projectId} />
            </Suspense>
            <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
              <StudioDesignPlatformWorkbench projectId={projectId} />
            </Suspense>
            <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
              <StudioArtCraftSuiteWorkbench projectId={projectId} />
            </Suspense>
          </div>
        </details>
      ) : null}
      {section === "story" && view === "localization" ? (
        <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
          <StudioLocalizationPanel projectId={projectId} locale={locale} />
        </Suspense>
      ) : null}
      {section === "assets" && view === "series" ? (
        <StudioSeriesKitPanel projectId={projectId} locale={locale} />
      ) : null}
      {section === "assets" && (view === "missing" || view === "rights") ? (
        <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
          <StudioCompatibilityReportsPanel projectId={projectId} locale={locale} />
        </Suspense>
      ) : null}
      {section === "assets" || section === "story" ? (
        <details className="rounded-2xl border border-line bg-card/85">
          <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]">
            {bt(
              "스튜디오 세계관 원장 · 프라이빗 에셋 금고 펼쳐 보기",
              "Show studio universe canon & private asset vault",
            )}
          </summary>
          <div className="border-t border-line p-3 sm:p-4">
            <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
              <StudioOrgUniverseVaultPanel />
            </Suspense>
          </div>
        </details>
      ) : null}
      {section === "settings" && view === "general" ? (
        <StudioAudiencePolicyPanel projectId={projectId} />
      ) : null}
      <ProjectWorkflowIntegrityDisclosure projectId={projectId} section={section} view={view} />
    </>
  );
}

/** 공유 검토, 집중 집필과 보관은 별도 진입 기준을 유지한다. */
export function StudioProjectIntegratedPage({
  section,
}: {
  readonly section: StudioProjectSection;
}) {
  const bt = useBilingual("StudioProjectIntegratedPage");
  const { projectId = "" } = useParams<{ projectId: string }>();
  const location = useLocation();
  const language = useI18n((state) => state.lang);
  const locale = localeFromLanguage(language);
  const decodedProjectId = decodeProjectId(projectId);
  const view = (() => {
    try {
      return resolveStudioProjectView(decodedProjectId, section, location.search).view;
    } catch {
      return studioProjectDefaultView(section);
    }
  })();

  if (section === "settings" && view === "archive") {
    return (
      <StudioProjectShellPage
        section={section}
        focusedWorkflow={decodedProjectId ? <StudioProjectArchiveSettingsPanel key={decodedProjectId} projectId={decodedProjectId} /> : undefined}
      />
    );
  }

  const focusedStory =
    section === "story" &&
    view === "script" &&
    readStudioLaunchDensity(location.search) === "focus";
  const { primary, secondary: workflow } = projectPanels({
    projectId: decodedProjectId, section, view, locale, focusedStory,
  }, new URLSearchParams(location.search).has("sharedReview"));
  const guidance = (
    <Suspense fallback={<ProjectGraphPanelFallback locale={locale} />}>
      <StudioProjectGraphContextBar projectId={decodedProjectId} locale={locale} />
      <StudioProjectMediaGuide section={section} />
    </Suspense>
  );
  const assistant = (
    <StudioProjectAssistantPanel
      projectId={decodedProjectId}
      section={section}
      locale={locale}
    />
  );
  return (
    <>
      <StudioProjectShellPage section={section} primaryWorkflow={primary} />
      {decodedProjectId ? (
        <Container size="wide" className="studio-project-secondary space-y-5 pb-10 sm:pb-14">
          {focusedStory ? (
            <>
              {workflow}
              <details className="rounded-2xl border border-line bg-card">
                <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  {bt("작품 정보·제작 도움말", "Project details and production help")}
                </summary>
                <div className="space-y-4 border-t border-line p-3">
                  {assistant}
                  {guidance}
                </div>
              </details>
            </>
          ) : (
            <>
              {workflow}
              {assistant}
              <details className="rounded-2xl border border-line bg-card/85">
                <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  {bt(
                    "작품 연결 구조 · 단계별 도움말 펼쳐 보기",
                    "Show project graph & step-by-step guide",
                  )}
                </summary>
                <div className="space-y-4 border-t border-line p-3 sm:p-4">{guidance}</div>
              </details>
            </>
          )}
        </Container>
      ) : null}
    </>
  );
}
