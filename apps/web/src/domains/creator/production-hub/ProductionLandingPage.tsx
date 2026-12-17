import "./production-hub-i18n";
import "../studio-shell/creator-workflow-surfaces.css";
import "./production-front-door.css";
import {
  ArrowRight, ChevronDown, Columns2, Download, Info, LayoutDashboard, Link2, Plus, RefreshCw,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import {
  getProductionPersonalInbox,
  getProductionProjectCollabRecord,
  listProductionProjects,
  type ProductionPersonalInboxItem,
  type ProductionProjectSummary,
} from "./production-dashboard-api";
import {
  buildProductionPortfolioCsv,
  downloadProductionPortfolioCsv,
  parsePortfolioHealthFilterParam,
  type PortfolioHealthFilter,
} from "./production-landing-csv";
import { formatProductionDay } from "./production-format";
import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";
import { SeriesWeekPreview } from "./SeriesWeekPreview";
import { SeriesWorkRow } from "./SeriesWorkRow";
import { ProductionLandingOverview } from "./ProductionLandingOverview";
import { LandingLazySectionErrorBoundary } from "./ProductionLandingLazySection";
import { ProductionPortfolioVisualBar } from "./ProductionPortfolioVisualBar";
import { ProductionCreateProjectEntry } from "./ProductionCreateProjectEntry";
import { ProductionGrandAtelierCollabHub } from "./ProductionGrandAtelierCollabHub";
import { ProductionMyReviewTriageSection } from "./ProductionMyReviewTriageSection";
import {
  ProductionEmptyPipelinePreview,
  ProductionModuleVisualGrid,
  ProductionVisualFlowBoard,
} from "./ProductionVisualFlowBoard";
import { openProductionDemoSession } from "./production-demo-adapter";
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { PRODUCTION_PROCESS_LABELS } from "./production-labels";
import { reviewInboxItemHref } from "./review-request-model";
import { ProductionPill, ProductionSampleBadge } from "./production-ui";
import type { ProductionTone } from "./production-tone";
import { CollabNotificationInbox } from "./CollabNotificationInbox";
import {
  collabInboxReadIds,
  markAllCollabInboxRead,
  markCollabInboxRead,
  projectCollabInbox,
  type CollabInboxItem,
} from "./collab-notification-model";
import {
  collabEventsFromPersonalInboxItems,
  collabEventsFromProjectAggregate,
  collabEventsFromTeamCommentThreads,
  loadCollabInboxReadIds,
  saveCollabInboxReadIds,
} from "./collab-notification-landing-source";
import { listStudioTeamComments } from "../workspace/team-comment-client";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { getApiErrorMessage } from "@/platform/api";
import { copyText } from "@/shared/lib/copy-text";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import { selectSeries } from "./series-status";
import { useT } from "@/shared/lib/i18n";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

const SAMPLE_BASE = "/production/projects/sample-project";

function createLazyAiCollabApprovalCompareStage() {
  return lazyRetry(
    () => import("@/shared/components/collaboration/AiCollabApprovalCompareStage").then((m) => ({ default: m.AiCollabApprovalCompareStage })), "AiCollabApprovalCompareStage");
}

function createLazyProductionQualityGapsPanel() {
  return lazyRetry(
    () => import("./quality-gaps/ProductionQualityGapsPanel").then((m) => ({ default: m.ProductionQualityGapsPanel })),
    "ProductionQualityGapsPanel",
  );
}

export function QualityToolsPanelErrorBoundary({ children, onRetry }: { readonly children: ReactNode; readonly onRetry: () => void }) {
  return (
    <LandingLazySectionErrorBoundary
      surface="production-quality-tools"
      message={{ ko: "제작 품질 도구를 열지 못했어요. 다른 화면은 그대로 쓸 수 있어요. 다시 시도해 주세요.", en: "Production quality tools could not be opened. The rest of this page still works. Try again." }}
      onRetry={onRetry}
    >
      {children}
    </LandingLazySectionErrorBoundary>
  );
}

/** 품질 도구 패널 안 앵커. 이 해시로 들어오면 접힌 패널을 열고 그 자리로 이동한다. */
const QUALITY_TOOL_ANCHOR_IDS: ReadonlySet<string> = new Set([
  "production-quality-gaps-title", "quality-comment-triage", "quality-cut-alt-text", "quality-tools-settings",
]);

function createLazyTeamPilotDemandSection() {
  return lazyRetry(
    () => import("@/domains/community/public/team-collaboration-feedback").then((m) => ({ default: m.TeamPilotDemandSection })), "TeamPilotDemandSection");
}

interface Copy {
  readonly ko: string;
  readonly en: string;
}

const INBOX_BUCKETS: Readonly<Record<ProductionPersonalInboxItem["bucket"], { readonly label: Copy; readonly tone: ProductionTone }>> = {
  dueToday: { label: { ko: "오늘 제출", en: "Due today" }, tone: "danger" },
  inProgress: { label: { ko: "진행 중", en: "In progress" }, tone: "accent" },
  review: { label: { ko: "내 검수", en: "To review" }, tone: "warning" },
  ready: { label: { ko: "시작 가능", en: "Ready" }, tone: "success" },
  waitingInput: { label: { ko: "입력 대기", en: "Waiting for input" }, tone: "warning" },
  blockingOthers: { label: { ko: "다음 작업 대기 중", en: "Others waiting" }, tone: "danger" },
};

function PortfolioSection({
  actorId,
  projects,
  selection,
  inboxItems,
  loading,
  error,
  onRetry,
  collabItems,
  collabLoading, collabError,
  onOpenCollabItem,
  onMarkAllCollabRead,
}: {
  readonly actorId: string;
  readonly projects: readonly ProductionProjectSummary[];
  readonly selection: ReturnType<typeof selectSeries>;
  readonly inboxItems: readonly ProductionPersonalInboxItem[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly collabItems: readonly CollabInboxItem[];
  readonly collabLoading: boolean; readonly collabError: string | null;
  readonly onOpenCollabItem: (item: CollabInboxItem) => void;
  readonly onMarkAllCollabRead: (visible: readonly CollabInboxItem[]) => void;
}) {
  const bt = useBilingual("ProductionLandingPage");
  const { pathname } = useLocation();
  const [, setSearchParams] = useSearchParams();
  const { filter: healthFilter, visible: visibleProjects, attentionCount, projectIds, unassigned } = selection;
  const [copiedPortfolioUrl, setCopiedPortfolioUrl] = useState<"idle" | "copied" | "failed">("idle");
  const [expandedTasks, setExpandedTasks] = useState(false);

  const selectHealthFilter = (nextHealth: PortfolioHealthFilter) => {
    setCopiedPortfolioUrl("idle");
    setExpandedTasks(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextHealth === "all") next.delete("health");
        else next.set("health", nextHealth);
        return next;
      },
      { replace: true },
    );
  };

  const selectedTasks = inboxItems.filter((item) => projectIds.has(item.projectId));
  const reviewTaskCount = selectedTasks.filter((item) => item.bucket === "review").length;
  const selectedNotices = healthFilter === "all"
    ? collabItems
    : collabItems.filter((item) => item.target.projectId && projectIds.has(item.target.projectId));

  const handleCopyPortfolioUrl = async () => {
    const query = healthFilter === "all" ? "" : new URLSearchParams({ health: healthFilter }).toString();
    const ok = await copyText(`${window.location.origin}${pathname}${query ? `?${query}` : ""}`);
    setCopiedPortfolioUrl(ok ? "copied" : "failed");
  };

  const handleExportPortfolioCsv = () => {
    const csv = buildProductionPortfolioCsv(visibleProjects, selectedTasks);
    downloadProductionPortfolioCsv("toonstudio-production-portfolio.csv", csv);
  };

  if (!loading && !error && projects.length === 0) {
    return (
      <div>
        <ProductionEmptyPipelinePreview />
        <ActionableEmptyState
          icon={LayoutDashboard}
          art="team"
          className="mt-6"
          title={bt("어떤 작품의 연재를 준비할까요?", "Which work are you preparing to release?")}
          description={bt("계정에 저장한 작품을 연결하면 회차별 마감과 담당자를 정하고, 원고에 수정 요청을 남길 수 있어요.", "Connect a saved work to set episode deadlines, assign tasks and leave notes on the page.")}
          primary={<ProductionCreateProjectEntry actorId={actorId} first />}
          secondary={{ href: "/create", label: bt("새 작품 시작하기", "Start a new work") }}
          sample={{ href: `${SAMPLE_BASE}/overview`, label: bt("예시로 먼저 보기", "Explore the sample") }}
        />
      </div>
    );
  }

  return (
    <section className="creator-workflow-panel mt-8 rounded-2xl border border-line bg-card p-4 sm:p-5" aria-labelledby="production-portfolio-title">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="production-portfolio-title" className="text-base font-semibold text-fg">{bt("내 작품과 일정", "My series and schedules")}</h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-fg-2">{bt("작품 상태를 고르면 일정과 할 일, 내려받을 목록이 함께 바뀌어요.", "Choose a status to filter the schedule, tasks and downloadable list.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleCopyPortfolioUrl()} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
            <Link2 className="size-4" aria-hidden="true" />
            {copiedPortfolioUrl === "copied" ? bt("목록 주소 복사됨", "Link copied") : copiedPortfolioUrl === "failed" ? bt("복사하지 못했어요. 주소창에서 직접 복사해 주세요", "Copy failed. Copy it from the address bar") : bt("목록 주소 복사", "Copy list link")}
          </button>
          <button type="button" disabled={loading || Boolean(error) || visibleProjects.length === 0} onClick={handleExportPortfolioCsv} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
            <Download className="size-4" aria-hidden="true" />
            {bt("목록과 할 일 받기 (CSV)", "Download series and tasks (CSV)")}
          </button>
          <Link className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })} to="/create"><Plus className="size-4" aria-hidden="true" />{bt("작품 시작하기", "Start a work")}</Link>
        </div>
      </header>
      {loading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label={bt("프로젝트 목록 불러오는 중", "Loading projects")} role="status">
          {[0, 1, 2].map((index) => <div key={index} className="h-44 rounded-2xl bg-raised motion-reduce:animate-none" />)}
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-bad/35 bg-bad/10 p-4">
          <p className="min-w-0 flex-1 text-sm text-fg">{error}</p>
          <button type="button" onClick={onRetry} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
            <RefreshCw size={13} aria-hidden="true" /> {bt("다시 불러오기", "Retry")}
          </button>
          <Link className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })} to={`${SAMPLE_BASE}/overview`}>{bt("그동안 샘플 보기", "Open the sample meanwhile")}</Link>
        </div>
      ) : (
        <div className="space-y-5">
          <ProductionPortfolioVisualBar
            totalCount={projects.length}
            attentionCount={attentionCount}
            filter={healthFilter}
            onSelect={selectHealthFilter}
          />
          <p className="text-xs leading-5 text-fg-2" role="status" aria-atomic="true">
            {formatI18nTemplate(bt("선택한 작품 {v0}개 · 미배정 작업 {v1}건", "{v0} series selected · {v1} unassigned tasks"), { v0: visibleProjects.length, v1: unassigned })}
          </p>
          {visibleProjects.length > 0 ? (
            <ProductionLandingOverview projects={visibleProjects} inboxItems={selectedTasks} />
          ) : null}
          {/* 결정 5: 나에게 온 검토·승인 요청을 작품 목록보다 위에 둔다. 헤더 진입점이 이 앵커로 온다. */}
          <div id="review-inbox" className="scroll-mt-24 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-fg">{bt("내가 맡은 일", "My tasks")}</h3>
                <p className="mt-1 text-xs text-fg-2">{bt("마감일은 한국 시간 기준이에요.", "Due dates use Korea Standard Time (KST).")}</p>
              </div>
              <span className="flex flex-wrap items-center gap-2">
                {reviewTaskCount > 0 ? (
                  <ProductionPill tone="warning" className="tabular-nums">{formatI18nTemplate(bt("승인 요청 {v0}건", "{v0} approvals for me"), { v0: reviewTaskCount })}</ProductionPill>
                ) : null}
                <ProductionPill tone="accent" className="tabular-nums">{formatI18nTemplate(bt("전체 {v0}건", "{v0} items"), { v0: selectedTasks.length })}</ProductionPill>
              </span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {selectedTasks.slice(0, expandedTasks ? selectedTasks.length : 8).map((item) => {
                const bucket = INBOX_BUCKETS[item.bucket];
                return (
                  <Link
                    key={`${item.bucket}:${item.projectId}:${item.taskId}`}
                    to={reviewInboxItemHref(item)}
                    className="rounded-xl bg-panel p-3 outline-none transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <ProductionPill tone={bucket.tone}>{bt(bucket.label.ko, bucket.label.en)}</ProductionPill>
                      <span className="text-xs tabular-nums text-fg-3">{formatProductionDay(item.dueAt, bt("미정", "No date"), bt("ko-KR", "en-US"))}</span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs font-semibold leading-5 text-fg">{item.taskTitle}</p>
                    <p className="mt-1 truncate text-xs tabular-nums text-fg-3">{item.projectTitle} · {(() => { const processLabel = PRODUCTION_PROCESS_LABELS[canonicalProductionProcessKey(item.processKey)]; return processLabel ? bt(processLabel.ko, processLabel.en) : item.processKey; })()} · {item.estimateHours === null ? bt("예상 시간 미입력", "No estimate") : `${item.estimateHours}h`}</p>
                    {item.bucket === "review" && item.episodeId ? (
                      <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent">
                        <Columns2 className="size-3.5" aria-hidden="true" />
                        {bt("비교 검수로 바로 열기", "Open in compare review")}
                      </p>
                    ) : null}
                  </Link>
                );
              })}
              {selectedTasks.length === 0 && visibleProjects.length > 0 ? (
                <p className="col-span-full text-sm leading-6 text-fg-2">
                  {bt("선택한 작품에서 맡은 일이 없어요.", "No tasks assigned to you for the selected series.")}
                </p>
              ) : null}
            </div>
            {selectedTasks.length > 8 ? (
              <button type="button" aria-expanded={expandedTasks} onClick={() => setExpandedTasks((open) => !open)}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}>
                {expandedTasks ? bt("할 일 접기", "Show fewer tasks")
                  : formatI18nTemplate(bt("할 일 {v0}건 더 보기", "Show {v0} more tasks"), { v0: selectedTasks.length - 8 })}
              </button>
            ) : null}
          </div>
          <div className="border-t border-line pt-4">
            <CollabNotificationInbox
              items={selectedNotices}
              loading={collabLoading} error={collabError}
              onOpenItem={onOpenCollabItem}
              onMarkAllRead={() => onMarkAllCollabRead(selectedNotices)}
            />
            <p className="mt-3 text-xs leading-5 text-fg-3">{bt("읽음 표시는 이 기기에 저장돼요.", "Read marks are stored on this device.")}</p>
          </div>
          <div className="production-series-list">
            {visibleProjects.map((project) => <SeriesWorkRow project={project} key={project.projectId} />)}
            {visibleProjects.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-4 text-xs text-fg-2 md:col-span-2 xl:col-span-3">
                {bt("이 조건에 맞는 작품이 없어요.", "No series match this filter.")}
              </p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}

export function ProductionLandingPage() {
  const userId = useApp((state) => state.userId);
  // 계정이 바뀌는 순간 이전 작품과 알림의 목록도 함께 닫는다.
  return <SeriesHome key={userId ? `member-${userId}` : "guest"} userId={userId ?? null} />;
}

function SeriesHome({ userId }: { readonly userId: string | null }) {
  const t = useT();
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const directoryMode = trimTrailingSlashes(pathname) === "/production/projects";
  const hasCollabDeepLink = /(?:^|[?&])(?:cut|revision|episode)=/u.test(search);
  const qualityToolAnchorId =
    hash.startsWith("#") && QUALITY_TOOL_ANCHOR_IDS.has(hash.slice(1)) ? hash.slice(1) : null;
  const bt = useBilingual("ProductionLandingPage");
  const [projects, setProjects] = useState<readonly ProductionProjectSummary[]>([]);
  const [inboxItems, setInboxItems] = useState<readonly ProductionPersonalInboxItem[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(Boolean(userId));
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [collabItems, setCollabItems] = useState<readonly CollabInboxItem[]>([]);
  const [collabLoading, setCollabLoading] = useState(false); const [collabError, setCollabError] = useState<string | null>(null);
  const [loadedAggregates, setLoadedAggregates] = useState<readonly ProductionProjectAggregate[]>([]);
  const [demoAggregate] = useState(() => openProductionDemoSession());
  const [projectsReloadToken, setProjectsReloadToken] = useState(0);
  const [guestCreateNoticeOpen, setGuestCreateNoticeOpen] = useState(false);
  const [collabDemoOpen, setCollabDemoOpen] = useState(hasCollabDeepLink);
  // 품질 도구는 처음 열 때만 마운트하고, 닫았다 열어도 입력이 남게 유지한다.
  // 품질 도구 앵커 해시로 들어오면 처음부터 열고 마운트한다.
  const [qualityToolsOpen, setQualityToolsOpen] = useState(qualityToolAnchorId !== null);
  const [qualityToolsMounted, setQualityToolsMounted] = useState(qualityToolAnchorId !== null);
  // 다시 시도는 새 지연 컴포넌트로 갈아 끼운다. 실패한 lazy는 같은 오류를
  // 캐시해, 같은 컴포넌트를 다시 렌더해도 청크를 다시 받지 않는다.
  const [LazyAiCollabApprovalCompareStage, setLazyAiCollabApprovalCompareStage] = useState(createLazyAiCollabApprovalCompareStage);
  const [LazyTeamPilotDemandSection, setLazyTeamPilotDemandSection] = useState(createLazyTeamPilotDemandSection);
  const [LazyProductionQualityGapsPanel, setLazyProductionQualityGapsPanel] = useState(createLazyProductionQualityGapsPanel);
  const [qualityToolsLoadAttempt, setQualityToolsLoadAttempt] = useState(0);
  const retryQualityToolsLoad = () => {
    setLazyProductionQualityGapsPanel(createLazyProductionQualityGapsPanel());
    setQualityToolsLoadAttempt((attempt) => attempt + 1);
  };
  const scrolledQualityAnchorRef = useRef<string | null>(null);
  const selection = selectSeries(projects, parsePortfolioHealthFilterParam(new URLSearchParams(search).get("health")));
  const reviewProjects = projectsLoading || projectsError || collabLoading ? []
    : loadedAggregates.filter((aggregate) => selection.projectIds.has(aggregate.projectId));

  useEffect(() => {
    if (hasCollabDeepLink) setCollabDemoOpen(true);
  }, [hasCollabDeepLink]);

  // 해시가 품질 도구 앵커로 바뀌면 접힌 패널을 연다. 사용자가 직접 닫은
  // 뒤에는 해시가 그대로라 다시 열리지 않는다.
  useEffect(() => {
    if (qualityToolAnchorId !== null) {
      setQualityToolsOpen(true);
      setQualityToolsMounted(true);
    }
  }, [hash, qualityToolAnchorId]);

  // 지연 로드되는 패널이 마운트된 뒤 앵커 자리로 스크롤한다. 같은 해시로는
  // 한 번만 이동해, 패널을 닫았다 다시 열 때 화면이 튀지 않게 한다.
  useEffect(() => {
    if (qualityToolAnchorId === null) {
      scrolledQualityAnchorRef.current = null;
      return;
    }
    if (!qualityToolsOpen || !qualityToolsMounted) return;
    if (scrolledQualityAnchorRef.current === hash) return;
    const scrollToAnchor = (): boolean => {
      const target = document.getElementById(qualityToolAnchorId);
      if (!target) return false;
      scrolledQualityAnchorRef.current = hash;
      target.scrollIntoView({ block: "start" });
      // 스크롤만 옮기면 키보드 포커스는 위에 남는다. 대상은 tabIndex=-1이라
      // 탭 순서에는 끼지 않고, preventScroll이라 방금 맞춘 위치가 유지된다.
      target.focus({ preventScroll: true });
      return true;
    };
    if (scrollToAnchor()) return;
    const observer = new MutationObserver(() => {
      if (scrollToAnchor()) {
        observer.disconnect();
        window.clearTimeout(timeout);
      }
    });
    const timeout = window.setTimeout(() => observer.disconnect(), 5000);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [hash, qualityToolAnchorId, qualityToolsLoadAttempt, qualityToolsMounted, qualityToolsOpen]);

  useEffect(() => {
    if (!userId) {
      setProjects([]);
      setInboxItems([]);
      setProjectsLoading(false);
      setProjectsError(null);
      return;
    }
    let active = true;
    setProjectsLoading(true);
    setProjectsError(null);
    void Promise.all([listProductionProjects(), getProductionPersonalInbox()])
      .then(([projectResult, inboxResult]) => {
        if (!active) return;
        setProjects(projectResult.projects);
        setInboxItems(inboxResult.items);
      })
      .catch(async (cause: unknown) => {
        if (active) setProjectsError(await getApiErrorMessage(cause, t("productionHub.landing.portfolioLoadFailed", "제작 포트폴리오를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")));
      })
      .finally(() => {
        if (active) setProjectsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, projectsReloadToken, t]);

  useEffect(() => {
    if (!userId) {
      setCollabItems([]);
      setLoadedAggregates([]);
      setCollabLoading(false); setCollabError(null);
      return;
    }
    if (projectsLoading) {
      setCollabLoading(true);
      return;
    }
    let active = true;
    setCollabLoading(true);
    const readIds = loadCollabInboxReadIds();
    const fetchedAggregates: ProductionProjectAggregate[] = [];
    const events = [
      ...collabEventsFromPersonalInboxItems(inboxItems, {
        projectUpdatedAtById: new Map(projects.map((project) => [project.projectId, project.updatedAt])),
        now: new Date(),
      }),
    ];
    void Promise.allSettled(
      projects.flatMap((project) => [
        getProductionProjectCollabRecord(project.projectId).then((record) => {
          if (
            "episodes" in record.aggregate &&
            Array.isArray((record.aggregate as Partial<ProductionProjectAggregate>).episodes) &&
            Array.isArray((record.aggregate as Partial<ProductionProjectAggregate>).assignments)
          ) {
            fetchedAggregates.push(record.aggregate as unknown as ProductionProjectAggregate);
          }
          const projected = collabEventsFromProjectAggregate(record.aggregate, userId);
          events.push(...projected.events);
          projected.serverReadIds.forEach((id) => readIds.add(id));
        }),
        listStudioTeamComments(project.workId, { status: "all", limit: 9, messageLimit: 51 }).then((response) => {
          events.push(
            ...collabEventsFromTeamCommentThreads(response.items, {
              projectId: project.projectId,
              currentUserId: userId,
            }),
          );
        }),
      ]),
    ).then((results) => {
      if (!active) return;
      setLoadedAggregates(fetchedAggregates);
      setCollabItems(projectCollabInbox(events, readIds));
      setCollabLoading(false);
      // 일부 작품만 실패해도 목록은 보여 주되, 완전한 목록으로 오인하지 않게 알린다.
      setCollabError(results.some((result) => result.status === "rejected") ? bt("일부 작품의 협업 알림을 불러오지 못했어요. 아래 목록이 완전하지 않을 수 있어요. 페이지를 새로고침해 다시 확인해 주세요.", "Some series' collaboration notices could not be loaded, so the list below may be incomplete. Refresh the page to check again.") : null);
    });
    return () => {
      active = false;
    };
  }, [bt, userId, projectsLoading, projects, inboxItems]);

  const handleOpenCollabItem = (item: CollabInboxItem) => {
    setCollabItems((previous) => {
      const next = markCollabInboxRead(previous, item.id);
      saveCollabInboxReadIds(collabInboxReadIds(next));
      return next;
    });
    navigate(item.target.href);
  };

  const handleMarkAllCollabRead = (visible: readonly CollabInboxItem[]) => {
    const ids = new Set(visible.map((item) => item.id));
    setCollabItems((previous) => {
      const next = markAllCollabInboxRead(previous, ids);
      saveCollabInboxReadIds(collabInboxReadIds(next));
      return next;
    });
  };

  const IntroHeading = userId ? "h2" : "h1";
  const intro = (
    <header className="creator-workflow-intro production-front-intro relative overflow-hidden rounded-2xl border border-line bg-panel p-4 sm:p-8 lg:p-10">
      <div className="relative grid items-center gap-10">
        <div>
          <div className="flex items-center gap-3.5">
            <span aria-hidden="true" data-spectrum-domain="collab" className="atelier-emblem-stage size-12 p-1.5 sm:size-14">
              <img src="/assets/studio/vibrant-sprites/emblem-production.webp" alt="" width={48} height={48} loading="eager" decoding="async" className="size-full object-contain" />
            </span>
            <IntroHeading className="max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-fg [text-wrap:balance] [word-break:keep-all] sm:text-5xl">
              {directoryMode
                ? bt("팀 프로젝트 찾기", "Find a team project")
                : bt("연재 관리", "Manage series")}
            </IntroHeading>
          </div>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-fg-2 [word-break:keep-all] sm:text-base">
            {bt(
              "회차마다 담당자와 마감을 정해요. 고칠 컷에 의견을 남기고 다음 공개일을 챙기세요.",
              "Assign each episode, set a deadline, mark the panels to revise and plan your next release.",
            )}
          </p>
          <div className="production-front-actions mt-7 flex flex-wrap gap-3">
            <Link className={buttonClass({ size: "lg", className: "min-h-12 w-full gap-2 sm:w-auto" })} to={`${SAMPLE_BASE}/overview`}>
              {bt("예시 작품 둘러보기", "Explore the sample series")} <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link className={buttonClass({ variant: "outline", size: "lg", className: "min-h-11" })} to="/create">
              {bt("새 작품 시작하기", "Start a new work")}
            </Link>
            {!userId && (
              <button
                type="button"
                aria-expanded={guestCreateNoticeOpen}
                onClick={() => setGuestCreateNoticeOpen((current) => !current)}
                className={buttonClass({ variant: "outline", size: "lg", className: "min-h-11 gap-2" })}
              >
                <Link2 className="size-4" aria-hidden="true" />
                <span>{bt("내 작품 연결하기", "Connect my work")}</span>
              </button>
            )}
          </div>
          {!userId && guestCreateNoticeOpen ? (
            <div
              role="status"
              data-testid="production-guest-create-notice"
              className="mt-3 rounded-xl border border-accent/35 bg-card p-3.5 text-xs leading-5 text-fg-2 [word-break:keep-all]"
            >
              <p className="font-semibold text-fg">
                {bt("내 작품을 연결하려면 로그인이 필요해요.", "Sign in to connect your saved work.")}
              </p>
              <p className="mt-1">
                {bt("로그인하면 계정에 저장한 작품을 고를 수 있어요. 예시 작품은 가입 없이 검수해 볼 수 있어요.", "Choose a work saved to your account, or try reviewing the sample without signing in.")}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "production-landing", mode: "login" })}
                  className={buttonClass({ size: "sm", className: "min-h-11 px-3.5 text-xs" })}
                >
                  {bt("로그인하기", "Sign in")}
                </button>
                <Link
                  to={`${SAMPLE_BASE}/overview`}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 px-3.5 text-xs" })}
                >
                  {bt("예시 작품 먼저 보기", "See the sample first")}
                </Link>
              </div>
            </div>
          ) : null}
          <p className="mt-4 flex items-center gap-2 text-xs text-fg-3 [word-break:keep-all]">
            <Info className="size-3.5 shrink-0" aria-hidden="true" />
            {bt("예시 작품은 로그인 없이 열 수 있어요. 연습한 내용은 새로고침하면 사라져요.", "Open the sample without signing in. Practice edits reset on reload.")}
          </p>
        </div>
        <SeriesWeekPreview
          demo={demoAggregate}
          sampleEpisode={new URLSearchParams(search).get("sampleEpisode")}
          onSampleEpisode={(episode) => {
            const query = new URLSearchParams(search);
            if (episode === "episode-12") query.delete("sampleEpisode");
            else query.set("sampleEpisode", episode);
            const updated = query.toString();
            if (updated !== search.slice(1)) {
              void navigate({ pathname, search: updated, hash }, { replace: true, preventScrollReset: true, state });
            }
          }}
        />
      </div>
    </header>
  );
  return (
    <div
      data-creator-workflow="production-home"
      data-spectrum-domain="collab"
      data-route-ready="production-home"
      className="min-h-dvh bg-canvas text-fg"
    >
      <CampusObjectSource objects={projects.slice(0, 8).flatMap((project) => {
        const id = encodeURIComponent(project.projectId);
        return [
          { id: project.projectId, title: project.title, href: `/production/projects/${id}/overview`, kind: "project" as const, exposure: "private" as const },
          { id: `${project.projectId}.review`, title: `${project.title} · 검수`, href: `/production/projects/${id}/review`, kind: "review" as const, exposure: "private" as const },
          { id: `${project.projectId}.handoff`, title: `${project.title} · 인계`, href: `/production/projects/${id}/handoff`, kind: "handoff" as const, exposure: "private" as const },
        ];
      })} />
      <div className="mx-auto max-w-[90rem] px-4 py-4 sm:px-6 lg:px-8">
        {userId ? (
          <>
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" data-spectrum-domain="collab" className="atelier-emblem-stage size-11 p-1.5">
                <img src="/assets/studio/vibrant-sprites/emblem-production.webp" alt="" width={36} height={36} loading="eager" decoding="async" className="size-full object-contain" />
              </span>
              <h1 className="text-2xl font-semibold text-fg [word-break:keep-all] sm:text-3xl">{bt("연재 관리", "Manage series")}</h1>
            </div>
            {!projectsLoading && (projectsError || projects.length > 0) ? <ProductionCreateProjectEntry actorId={userId} /> : null}
          </header>
          <PortfolioSection
            actorId={userId}
            projects={projects}
            selection={selection}
            inboxItems={inboxItems}
            loading={projectsLoading}
            error={projectsError}
            onRetry={() => setProjectsReloadToken((token) => token + 1)}
            collabItems={collabItems}
            collabLoading={collabLoading} collabError={collabError}
            onOpenCollabItem={handleOpenCollabItem}
            onMarkAllCollabRead={handleMarkAllCollabRead}
          />
          </>
        ) : directoryMode ? (
          <section className="creator-workflow-panel mt-8 rounded-2xl border border-line bg-card p-5" aria-labelledby="production-directory-title">
            <h2 id="production-directory-title" className="text-base font-semibold text-fg">{bt("로그인하면 팀 작품을 볼 수 있어요", "Sign in to see your team production projects here")}</h2>
            <p className="mt-1 max-w-3xl text-xs leading-6 text-fg-2">{bt("팀의 마감과 검수 상태는 여기서 확인해요. 이 기기에 저장한 원고는 내 작업에서 이어 그릴 수 있어요.", "Check team deadlines and reviews here. Open My work to keep drawing on this device.")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link className={buttonClass({ className: "min-h-11" })} to="/studio">{bt("내 작업", "My work")}</Link>
              <Link className={buttonClass({ variant: "outline", className: "min-h-11" })} to={`${SAMPLE_BASE}/overview`}>{bt("예시 작품 둘러보기", "Explore the sample series")}</Link>
            </div>
          </section>
        ) : null}

        {userId ? <details className="group mt-6 rounded-2xl border border-line bg-panel">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">{bt("샘플 체험과 제작 안내", "Sample and production guide")}<ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" /></summary>
          {intro}
          <ProductionVisualFlowBoard />
        </details> : <>
          {intro}
          <ProductionVisualFlowBoard />
        </>}
        {userId ? (
          reviewProjects.length > 0 ? (
            <ProductionMyReviewTriageSection
              aggregates={reviewProjects}
              roleLens="art"
              viewerAssignmentIds={reviewProjects.flatMap((aggregate) =>
                aggregate.assignments
                  .filter((assignment) =>
                    aggregate.parties.some((party) => party.id === assignment.partyId && party.accountUserId === userId),
                  )
                  .map((assignment) => assignment.id),
              )}
              showProjectTitle
              className="mt-6"
            />
          ) : !projectsLoading && !projectsError && projects.length === 0 ? (
            <section className="mt-6 space-y-2" aria-label={bt("샘플 검수 대기열 미리보기", "Sample review triage preview")}>
              <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-fg-2 [word-break:keep-all]">
                <ProductionSampleBadge label={bt("예시 데이터", "Example data")} />
                <span>
                  {bt(
                    "연결된 팀 프로젝트가 아직 없어 샘플 검수 대기열을 미리 보여 드리고 있어요.",
                    "No connected team projects yet — showing the sample review queue as a preview.",
                  )}
                </span>
              </div>
              <ProductionMyReviewTriageSection
                aggregates={[demoAggregate]}
                roleLens="art"
                showProjectTitle
              />
            </section>
          ) : null
        ) : (
          <details
            data-testid="production-guest-review-triage-disclosure"
            className="group/triage-demo mt-6 rounded-2xl border border-line bg-card p-3 sm:p-4"
          >
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-1 text-sm font-semibold text-fg outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
              <span className="flex flex-wrap items-center gap-2 [word-break:keep-all]">
                <span>{bt("샘플 검수 대기열 체험해 보기", "Preview sample review triage queue")}</span>
                <ProductionSampleBadge label={bt("예시 데이터", "Example data")} />
              </span>
              <ChevronDown className="size-4 shrink-0 transition-transform group-open/triage-demo:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <ProductionMyReviewTriageSection
              aggregates={[demoAggregate]}
              roleLens="art"
              showProjectTitle
              className="mt-3 border-0 bg-transparent p-0 shadow-none sm:p-0"
            />
          </details>
        )}
        <details
          open={collabDemoOpen}
          onToggle={(event) => {
            if (event.target === event.currentTarget) {
              setCollabDemoOpen(event.currentTarget.open);
            }
          }}
          className="group/collab-demo mt-6 rounded-2xl border border-line bg-card p-3 sm:p-4"
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-1 text-sm font-semibold text-fg outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className="flex flex-wrap items-center gap-2 [word-break:keep-all]">
              <span>{bt("공동 작업과 핀 검수 체험실 열기", "Open live collaboration & pin review lab")}</span>
              <ProductionSampleBadge label={bt("예시 데이터", "Example data")} />
            </span>
            <ChevronDown className="size-4 shrink-0 transition-transform group-open/collab-demo:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <ProductionGrandAtelierCollabHub />
        </details>
        <LandingLazySectionErrorBoundary
          surface="production-ai-collab-compare"
          className="mt-6"
          message={{ ko: "협업·승인 비교 화면을 열지 못했어요. 다른 화면은 그대로 쓸 수 있어요. 다시 시도해 주세요.", en: "The collaboration and approval comparison could not be opened. The rest of this page still works. Try again." }}
          onRetry={() => setLazyAiCollabApprovalCompareStage(createLazyAiCollabApprovalCompareStage())}
        >
          <Suspense fallback={null}>
            <LazyAiCollabApprovalCompareStage
              id="ai-collab-compare"
              pilotHref="#team-pilot-demand"
              sampleHref={`${SAMPLE_BASE}/overview`}
              compareDetailHref="/compare/studio#ai-collab-compare"
              className="mt-6"
            />
          </Suspense>
        </LandingLazySectionErrorBoundary>
        <LandingLazySectionErrorBoundary
          surface="production-team-pilot-demand"
          className="mt-6"
          message={{ ko: "팀 파일럿 수요 조사 화면을 열지 못했어요. 다른 화면은 그대로 쓸 수 있어요. 다시 시도해 주세요.", en: "The team pilot demand survey could not be opened. The rest of this page still works. Try again." }}
          onRetry={() => setLazyTeamPilotDemandSection(createLazyTeamPilotDemandSection())}
        >
          <Suspense fallback={null}>
            <LazyTeamPilotDemandSection
              id="team-pilot-demand"
              defaultExpanded
              className="mt-6"
            />
          </Suspense>
        </LandingLazySectionErrorBoundary>
        <details
          open={qualityToolsOpen}
          onToggle={(event) => {
            if (event.target === event.currentTarget) {
              setQualityToolsOpen(event.currentTarget.open);
              if (event.currentTarget.open) setQualityToolsMounted(true);
            }
          }}
          className="group/quality-tools mt-6 rounded-2xl border border-line bg-card p-3 sm:p-4"
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-1 text-sm font-semibold text-fg outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className="flex flex-wrap items-center gap-2 [word-break:keep-all]">
              <span>{bt("제작 품질 도구 열기", "Open production quality tools")}</span>
              <span className="text-xs font-normal text-fg-2">{bt("베타 시범 서비스", "Beta pilot")}</span>
            </span>
            <ChevronDown className="size-4 shrink-0 transition-transform group-open/quality-tools:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          {qualityToolsMounted ? (
            <QualityToolsPanelErrorBoundary onRetry={retryQualityToolsLoad}>
              <Suspense fallback={<p role="status" className="flex min-h-11 items-center px-1 text-xs text-fg-2">{bt("제작 품질 도구를 불러오는 중이에요.", "Loading production quality tools.")}</p>}>
                <LazyProductionQualityGapsPanel userId={userId} />
              </Suspense>
            </QualityToolsPanelErrorBoundary>
          ) : null}
        </details>
        <ProductionModuleVisualGrid />
      </div>
    </div>
  );
}
