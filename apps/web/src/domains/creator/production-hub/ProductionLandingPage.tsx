import "./production-hub-i18n";
import "../studio-shell/creator-workflow-surfaces.css";
import "./production-front-door.css";
import {
  ArrowRight, BadgeCheck, BriefcaseBusiness, ChevronDown, ClipboardCheck, Columns2, Download,
  GalleryVerticalEnd, Info, Kanban, Layers3, LayoutDashboard, Link2, MessageSquareMore,
  Plus, RefreshCw, Users, type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import { ProductionPortfolioVisualBar } from "./ProductionPortfolioVisualBar";
import { ProductionCreateProjectEntry } from "./ProductionCreateProjectEntry";
import { ProductionGrandAtelierCollabHub } from "./ProductionGrandAtelierCollabHub";
import { ProductionMyReviewTriageSection } from "./ProductionMyReviewTriageSection";
import { openProductionDemoSession } from "./production-demo-adapter";
import type { ProductionProjectAggregate } from "@toonstudio/core/production";
import { PRODUCTION_PROCESS_LABELS } from "./production-labels";
import { reviewInboxItemHref } from "./review-request-model";
import { ProductionPill, ProductionSampleBadge, type ProductionTone } from "./production-ui";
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
import { listStudioTeamComments } from "../studio-team-comment-client";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { getApiErrorMessage } from "@/platform/api";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { selectSeries } from "./series-status";
import { useT } from "@/shared/lib/i18n";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

const SAMPLE_BASE = "/production/projects/sample-project";

interface Copy {
  readonly ko: string;
  readonly en: string;
}

interface FlowStep {
  readonly id: string;
  readonly domain: "3d" | "draw" | "market";
  readonly icon: LucideIcon;
  readonly title: Copy;
  readonly copy: Copy;
  readonly href: string;
}

const FLOW_STEPS: readonly FlowStep[] = [
  {
    id: "board",
    domain: "3d",
    icon: Kanban,
    title: { ko: "마감 정하기", en: "Set deadlines" },
    copy: { ko: "담당과 마감을 정하고 진행 상태를 확인하세요.", en: "Set owners and deadlines, then follow progress." },
    href: `${SAMPLE_BASE}/production?boardLayout=process`,
  },
  {
    id: "room",
    domain: "draw",
    icon: MessageSquareMore,
    title: { ko: "수정 요청하기", en: "Request changes" },
    copy: { ko: "원고 위에 수정할 곳을 표시하세요.", en: "Mark the places that need changes on the page." },
    href: `${SAMPLE_BASE}/episodes/episode-12`,
  },
  {
    id: "approve",
    domain: "market",
    icon: BadgeCheck,
    title: { ko: "검수하고 승인하기", en: "Review and approve" },
    copy: { ko: "수정 요청과 승인 상태를 확인하세요.", en: "Check requested changes and approvals." },
    href: `${SAMPLE_BASE}/review`,
  },
];

interface ModuleCard {
  readonly icon: LucideIcon;
  readonly title: Copy;
  readonly copy: Copy;
  readonly href: string;
}

const MODULES: readonly ModuleCard[] = [
  { icon: Kanban, title: { ko: "공정 보드", en: "Process board" }, copy: { ko: "담당과 마감, 진행 상태 관리", en: "Manage owners, deadlines and progress" }, href: `${SAMPLE_BASE}/production` },
  { icon: MessageSquareMore, title: { ko: "회차 룸", en: "Episode room" }, copy: { ko: "원고 뷰어와 핀 코멘트", en: "Page viewer with pinned comments" }, href: `${SAMPLE_BASE}/episodes/episode-12` },
  { icon: Layers3, title: { ko: "원고·버전", en: "Manuscripts" }, copy: { ko: "최신본과 최종본을 나눠 관리", en: "Latest vs. final versions" }, href: `${SAMPLE_BASE}/manuscripts` },
  { icon: Columns2, title: { ko: "버전 비교", en: "Compare versions" }, copy: { ko: "선화와 채색을 나란히 확인", en: "Compare line art and color versions" }, href: `${SAMPLE_BASE}/episodes/episode-12?roomView=compare` },
  { icon: ClipboardCheck, title: { ko: "검수·승인", en: "Review" }, copy: { ko: "역할별 승인과 게시 조건 확인", en: "Check role approvals and publishing requirements" }, href: `${SAMPLE_BASE}/review` },
  { icon: Users, title: { ko: "사람·권한", en: "People & access" }, copy: { ko: "소유자부터 게스트까지 역할별 권한", en: "Owner, admin, member, guest" }, href: "/team/people" },
  { icon: BriefcaseBusiness, title: { ko: "구인·의뢰", en: "Hiring" }, copy: { ko: "팀원 모집과 작업 의뢰", en: "Recruit and commission work" }, href: "/collaborate" },
  { icon: GalleryVerticalEnd, title: { ko: "검수본 공개 전시", en: "Approved showcase" }, copy: { ko: "작가가 공개를 허락한 검수본", en: "Reviews creators chose to show" }, href: "/showcase/reviews" },
  { icon: LayoutDashboard, title: { ko: "샘플 프로젝트", en: "Sample project" }, copy: { ko: "로그인 없이 전체 흐름 체험", en: "Try the whole flow without signing in" }, href: `${SAMPLE_BASE}/overview` },
];

const INBOX_BUCKETS: Readonly<Record<ProductionPersonalInboxItem["bucket"], { readonly label: Copy; readonly tone: ProductionTone }>> = {
  dueToday: { label: { ko: "오늘 제출", en: "Due today" }, tone: "danger" },
  inProgress: { label: { ko: "진행 중", en: "In progress" }, tone: "accent" },
  review: { label: { ko: "내 검수", en: "To review" }, tone: "warning" },
  ready: { label: { ko: "시작 가능", en: "Ready" }, tone: "success" },
  waitingInput: { label: { ko: "입력 대기", en: "Waiting for input" }, tone: "warning" },
  blockingOthers: { label: { ko: "다른 작업 차단", en: "Blocking others" }, tone: "danger" },
};

function FlowCards() {
  const bt = useBilingual("ProductionLandingPage");
  return (
    <section aria-labelledby="production-flow-title" className="production-front-flow mt-6 sm:mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="production-flow-title" className="text-xl font-semibold tracking-tight text-fg [word-break:keep-all]">{bt("어떤 작업을 해 볼까요?", "What would you like to try?")}</h2>
          <p className="mt-1 text-sm text-fg-2">{bt("《밤의 우편배달부》 팀에서 마감과 원고 수정을 연습해 보세요.", "Try setting a deadline or marking a revision with the Night Mail Carrier team.")}</p>
        </div>
        <ProductionSampleBadge label={bt("예시 데이터", "Example data")} />
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {FLOW_STEPS.map((step) => {
          const Icon = step.icon;
          return (
            <li key={step.id}>
              <Link
                to={step.href}
                data-spectrum-domain={step.domain}
                className="group flex h-full min-h-24 overflow-hidden rounded-2xl border border-line bg-card outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none sm:flex-col"
              >
                <span className="production-front-step" aria-hidden="true"><Icon size={22} /></span>
                <span className="flex min-w-0 flex-1 flex-col p-3 sm:p-4">
                  <span className="flex items-center gap-2 text-sm font-semibold text-fg">
                    {bt(step.title.ko, step.title.en)}
                  </span>
                  <span className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt(step.copy.ko, step.copy.en)}</span>
                  <span className="production-front-cta mt-auto inline-flex items-center gap-1 pt-2 text-xs font-semibold">
                    {bt("열어 보기", "Open")}
                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function ModuleGrid() {
  const bt = useBilingual("ProductionLandingPage");
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !details?.open) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }
    details.addEventListener("keydown", closeOnEscape);
    return () => details.removeEventListener("keydown", closeOnEscape);
  }, []);
  return (
    <section className="mt-6" aria-label={bt("연재 관리 도구", "Series management tools")}>
      <details ref={detailsRef} aria-labelledby="production-tools-title" className="group/tools rounded-2xl border border-line bg-card p-3 sm:p-4">
        <summary id="production-tools-title" className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-1 text-sm font-semibold text-fg outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          {bt("제작 도구 더 보기", "More production tools")}
          <ChevronDown className="size-4 shrink-0 transition-transform group-open/tools:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <p className="mt-2 text-xs leading-5 text-fg-2">{bt("원고와 버전, 팀 관리, 구인·의뢰 도구가 모여 있어요. 샘플 화면의 데이터는 모두 예시예요.", "Find manuscripts, versions, team management and hiring. Data in sample screens is illustrative.")}</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((module) => {
            const Icon = module.icon;
            return (
              <li key={module.href + module.title.ko}>
                <Link
                  to={module.href}
                  className="group flex h-full min-h-12 items-start gap-3 rounded-xl border border-line bg-panel p-3 outline-none transition-colors hover:border-accent/45 focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon className="size-4" aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <strong className="block text-sm font-semibold text-fg group-hover:text-accent">{bt(module.title.ko, module.title.en)}</strong>
                    <span className="mt-1 block text-xs leading-5 text-fg-2">{bt(module.copy.ko, module.copy.en)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </details>
      <p className="mt-2 px-1 text-xs text-fg-3">{bt("원고·버전, 사람·권한, 구인·의뢰는 더 보기에서 찾으세요.", "Find manuscripts, people, access and hiring in More tools.")}</p>
    </section>
  );
}

function PortfolioSection({
  actorId,
  projects,
  selection,
  inboxItems,
  loading,
  error,
  onRetry,
  collabItems,
  collabLoading,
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
  readonly collabLoading: boolean;
  readonly onOpenCollabItem: (item: CollabInboxItem) => void;
  readonly onMarkAllCollabRead: (visible: readonly CollabInboxItem[]) => void;
}) {
  const bt = useBilingual("ProductionLandingPage");
  const { pathname } = useLocation();
  const [, setSearchParams] = useSearchParams();
  const { filter: healthFilter, visible: visibleProjects, attentionCount, projectIds, unassigned } = selection;
  const [copiedPortfolioUrl, setCopiedPortfolioUrl] = useState(false);
  const [expandedTasks, setExpandedTasks] = useState(false);

  const selectHealthFilter = (nextHealth: PortfolioHealthFilter) => {
    setCopiedPortfolioUrl(false);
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
  const selectedNotices = healthFilter === "all"
    ? collabItems
    : collabItems.filter((item) => item.target.projectId && projectIds.has(item.target.projectId));

  const handleCopyPortfolioUrl = async () => {
    const query = healthFilter === "all" ? "" : new URLSearchParams({ health: healthFilter }).toString();
    const ok = await copyText(`${window.location.origin}${pathname}${query ? `?${query}` : ""}`);
    setCopiedPortfolioUrl(ok);
  };

  const handleExportPortfolioCsv = () => {
    const csv = buildProductionPortfolioCsv(visibleProjects, selectedTasks);
    downloadProductionPortfolioCsv("toonstudio-production-portfolio.csv", csv);
  };

  if (!loading && !error && projects.length === 0) {
    return (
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
            {copiedPortfolioUrl ? bt("목록 주소 복사됨", "Link copied") : bt("목록 주소 복사", "Copy list link")}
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
            {bt(`선택한 작품 ${visibleProjects.length}개 · 미배정 작업 ${unassigned}건`, `${visibleProjects.length} series selected · ${unassigned} unassigned tasks`)}
          </p>
          {visibleProjects.length > 0 ? (
            <ProductionLandingOverview projects={visibleProjects} inboxItems={selectedTasks} />
          ) : null}
          <div className="production-series-list">
            {visibleProjects.map((project) => <SeriesWorkRow project={project} key={project.projectId} />)}
            {visibleProjects.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-4 text-xs text-fg-2 md:col-span-2 xl:col-span-3">
                {bt("이 조건에 맞는 작품이 없어요.", "No series match this filter.")}
              </p>
            ) : null}
          </div>
          <div className="border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-fg">{bt("내가 맡은 일", "My tasks")}</h3>
                <p className="mt-1 text-xs text-fg-2">{bt("마감일은 한국 시간 기준이에요.", "Due dates use Korea Standard Time (KST).")}</p>
              </div>
              <ProductionPill tone="accent" className="tabular-nums">{bt(`전체 ${selectedTasks.length}건`, `${selectedTasks.length} items`)}</ProductionPill>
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
                  : bt(`할 일 ${selectedTasks.length - 8}건 더 보기`, `Show ${selectedTasks.length - 8} more tasks`)}
              </button>
            ) : null}
          </div>
          <div className="border-t border-line pt-4">
            <CollabNotificationInbox
              items={selectedNotices}
              loading={collabLoading}
              onOpenItem={onOpenCollabItem}
              onMarkAllRead={() => onMarkAllCollabRead(selectedNotices)}
            />
            <p className="mt-3 text-xs leading-5 text-fg-3">{bt("읽음 표시는 이 기기에 저장돼요.", "Read marks are stored on this device.")}</p>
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
  const bt = useBilingual("ProductionLandingPage");
  const [projects, setProjects] = useState<readonly ProductionProjectSummary[]>([]);
  const [inboxItems, setInboxItems] = useState<readonly ProductionPersonalInboxItem[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(Boolean(userId));
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [collabItems, setCollabItems] = useState<readonly CollabInboxItem[]>([]);
  const [collabLoading, setCollabLoading] = useState(false);
  const [loadedAggregates, setLoadedAggregates] = useState<readonly ProductionProjectAggregate[]>([]);
  const [demoAggregate] = useState(() => openProductionDemoSession());
  const [projectsReloadToken, setProjectsReloadToken] = useState(0);
  const [guestCreateNoticeOpen, setGuestCreateNoticeOpen] = useState(false);
  const [collabDemoOpen, setCollabDemoOpen] = useState(hasCollabDeepLink);
  const selection = selectSeries(projects, parsePortfolioHealthFilterParam(new URLSearchParams(search).get("health")));
  const reviewProjects = projectsLoading || projectsError || collabLoading ? []
    : loadedAggregates.filter((aggregate) => selection.projectIds.has(aggregate.projectId));

  useEffect(() => {
    if (hasCollabDeepLink) setCollabDemoOpen(true);
  }, [hasCollabDeepLink]);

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
      setCollabLoading(false);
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
    ).then(() => {
      if (!active) return;
      setLoadedAggregates(fetchedAggregates);
      setCollabItems(projectCollabInbox(events, readIds));
      setCollabLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId, projectsLoading, projects, inboxItems]);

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
          <IntroHeading className="max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-fg [text-wrap:balance] [word-break:keep-all] sm:text-5xl">
            {directoryMode
              ? bt("팀 프로젝트 찾기", "Find a team project")
              : bt("연재 관리", "Manage series")}
          </IntroHeading>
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
            <h1 className="text-2xl font-semibold text-fg sm:text-3xl">{bt("연재 관리", "Manage series")}</h1>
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
            collabLoading={collabLoading}
            onOpenCollabItem={handleOpenCollabItem}
            onMarkAllCollabRead={handleMarkAllCollabRead}
          />
          </>
        ) : directoryMode ? (
          <section className="creator-workflow-panel mt-8 rounded-2xl border border-line bg-card p-5" aria-labelledby="production-directory-title">
            <h2 id="production-directory-title" className="text-base font-semibold text-fg">{bt("로그인하면 팀 제작 프로젝트가 여기에 보여요", "Sign in to see your team production projects here")}</h2>
            <p className="mt-1 max-w-3xl text-xs leading-6 text-fg-2">{bt("로그인하면 팀 프로젝트를 일정, 담당, 검수 상태와 함께 볼 수 있어요. 이 기기에 있는 개인 작품은 작품 라이브러리에서 이어서 작업하세요.", "Sign in to see team projects with schedule, owners and review status. Personal works stay in your library.")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link className={buttonClass({ className: "min-h-11" })} to="/studio">{bt("내 작품 라이브러리", "My library")}</Link>
              <Link className={buttonClass({ variant: "outline", className: "min-h-11" })} to={`${SAMPLE_BASE}/overview`}>{bt("샘플 제작 프로젝트", "Sample project")}</Link>
            </div>
          </section>
        ) : null}

        {userId ? <details className="group mt-6 rounded-2xl border border-line bg-panel">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">{bt("샘플 체험과 제작 안내", "Sample and production guide")}<ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" /></summary>
          {intro}
          <FlowCards />
        </details> : <>
          {intro}
          <FlowCards />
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
        <ModuleGrid />
      </div>
    </div>
  );
}
