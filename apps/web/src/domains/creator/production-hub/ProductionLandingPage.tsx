import "./production-hub-i18n";
import "../studio-shell/creator-workflow-surfaces.css";
import "./production-front-door.css";
import {
  BarChart3, Bell, BookOpen, ChevronDown, ClipboardCheck, Columns2, Download, Film, Headphones, Link2, LogIn, MapPin, MoreHorizontal, Plus, RefreshCw, SlidersHorizontal, Users, Workflow,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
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
import { SeriesWorkRow } from "./SeriesWorkRow";
import { ProductionLandingOverview } from "./ProductionLandingOverview";
import { ProductionPortfolioVisualBar } from "./ProductionPortfolioVisualBar";
import { ProductionCreateProjectEntry } from "./ProductionCreateProjectEntry";
import { ProductionGrandAtelierCollabHub } from "./ProductionGrandAtelierCollabHub";
import { ProductionMyReviewTriageSection } from "./ProductionMyReviewTriageSection";
import { ProductionModuleVisualGrid, ProductionVisualFlowBoard } from "./ProductionVisualFlowBoard";
import { ProductionManuscriptWall } from "./ProductionManuscriptWall";
import { ProductionLandingExtras, type ExtraPanel, type ExtraPanelId } from "./ProductionLandingExtras";
import { LandingLazySectionErrorBoundary } from "./ProductionLandingLazySection";
import { exampleWall, wallFromTasks, wallReleases } from "./manuscript-wall-model";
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
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtrasDock } from "@/shared/components/scene/PageExtras";
import "@/shared/components/scene/scene.css";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { getApiErrorMessage } from "@/platform/api";
import { copyText } from "@/shared/lib/copy-text";
import { getCurrentUiLocale, formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import { selectSeries } from "./series-status";
import { useT } from "@/shared/lib/i18n";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";
import "./manuscript-wall.css";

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

/** 품질 도구 안의 자리. 이 해시로 들어오면 품질 도구를 열고 그 자리로 간다. */
const QUALITY_TOOL_ANCHOR_IDS: ReadonlySet<string> = new Set([
  "production-quality-gaps-title",
  "quality-comment-triage",
  "quality-cut-alt-text",
  "quality-tools-settings",
]);

const REVIEW_INBOX_ID = "review-inbox";
const SAMPLE_BASE = "/production/projects/sample-project";
/** 예전 /production 쪽 안 앵커 → 옮긴 자리. */
const MOVED_ANCHORS: Readonly<Record<string, string>> = {
  "#ai-collab-compare": "/compare/studio#ai-collab-compare",
  "#team-pilot-demand": "/community/participate#community-team-pilot-demand",
};

const PRODUCTION_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["production-landing"];
const PRODUCTION_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-production-serialization") ??
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const PRODUCTION_VIDEO_OVERVIEW =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-market-fit-collab") ??
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[2];
const PRODUCTION_VIDEO_CAPTIONS_SRC = "/audio/notebooklm-guides/guide-market-fit-collab.vtt";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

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
  projects,
  selection,
  inboxItems,
  loading,
  error,
  onRetry,
  collabItems,
  collabLoading,
  collabError,
  onOpenCollabItem,
  onMarkAllCollabRead,
}: {
  readonly projects: readonly ProductionProjectSummary[];
  readonly selection: ReturnType<typeof selectSeries>;
  readonly inboxItems: readonly ProductionPersonalInboxItem[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly collabItems: readonly CollabInboxItem[];
  readonly collabLoading: boolean;
  readonly collabError: string | null;
  readonly onOpenCollabItem: (item: CollabInboxItem) => void;
  readonly onMarkAllCollabRead: (visible: readonly CollabInboxItem[]) => void;
}) {
  const bt = useBilingual("ProductionLandingPage");
  const [, setSearchParams] = useSearchParams();
  const { filter: healthFilter, visible: visibleProjects, attentionCount, projectIds, unassigned } = selection;
  const [expandedTasks, setExpandedTasks] = useState(false);

  const selectHealthFilter = (nextHealth: PortfolioHealthFilter) => {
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
  const unread = selectedNotices.filter((item) => !item.read).length;

  if (!loading && !error && projects.length === 0) return null;

  return (
    <section className="mt-6 space-y-5" aria-labelledby="production-portfolio-title">
      <h2 id="production-portfolio-title" className="sr-only">{bt("내 작품과 일정", "My series and schedules")}</h2>
      {loading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label={bt("프로젝트 목록 불러오는 중", "Loading projects")} role="status">
          {[0, 1, 2].map((index) => <div key={index} className="h-24 rounded-2xl bg-raised motion-reduce:animate-none" />)}
        </div>
      ) : error ? (
        <div id={REVIEW_INBOX_ID} tabIndex={-1} role="alert" className="scroll-mt-24 flex flex-wrap items-center gap-3 rounded-xl border border-bad/35 bg-bad/10 p-4">
          <p className="min-w-0 flex-1 text-sm text-fg">{error}</p>
          <button type="button" onClick={onRetry} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
            <RefreshCw size={13} aria-hidden="true" /> {bt("다시 불러오기", "Retry")}
          </button>
          <Link className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })} to={`${SAMPLE_BASE}/overview`}>{bt("예시 보기", "Open sample")}</Link>
        </div>
      ) : (
        <>
          <ProductionPortfolioVisualBar
            totalCount={projects.length}
            attentionCount={attentionCount}
            filter={healthFilter}
            onSelect={selectHealthFilter}
          />
          <p className="sr-only" role="status" aria-atomic="true">
            {formatI18nTemplate(bt("선택한 작품 {v0}개 · 미배정 작업 {v1}건", "{v0} series selected · {v1} unassigned tasks"), { v0: visibleProjects.length, v1: unassigned })}
          </p>
          {/* 헤더의 검수 요청 진입점이 이 앵커로 온다. */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 id={REVIEW_INBOX_ID} tabIndex={-1} className="scroll-mt-24 text-base font-semibold text-fg">{bt("내가 맡은 일", "My tasks")}</h3>
              <span className="flex flex-wrap items-center gap-2">
                {reviewTaskCount > 0 ? (
                  <ProductionPill tone="warning" className="tabular-nums">{formatI18nTemplate(bt("승인 {v0}", "{v0} to approve"), { v0: reviewTaskCount })}</ProductionPill>
                ) : null}
                <span title={bt("마감일은 한국 시간 기준이에요.", "Due dates use Korea Standard Time (KST).")}>
                  <ProductionPill tone="accent" className="tabular-nums">{selectedTasks.length} · KST</ProductionPill>
                </span>
              </span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {selectedTasks.slice(0, expandedTasks ? selectedTasks.length : 8).map((item) => {
                const bucket = INBOX_BUCKETS[item.bucket];
                const processLabel = PRODUCTION_PROCESS_LABELS[canonicalProductionProcessKey(item.processKey)];
                return (
                  <Link
                    key={`${item.bucket}:${item.projectId}:${item.taskId}`}
                    to={reviewInboxItemHref(item)}
                    className="rounded-xl bg-panel p-3 outline-none transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <ProductionPill tone={bucket.tone}>{bt(bucket.label.ko, bucket.label.en)}</ProductionPill>
                      <span className="text-xs tabular-nums text-fg-3">{formatProductionDay(item.dueAt, bt("미정", "No date"), getCurrentUiLocale())}</span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm font-semibold leading-5 text-fg">{item.taskTitle}</p>
                    <p className="mt-1 truncate text-xs tabular-nums text-fg-3">
                      {item.projectTitle} · {processLabel ? bt(processLabel.ko, processLabel.en) : item.processKey}{item.estimateHours === null ? "" : ` · ${item.estimateHours}h`}
                    </p>
                    {item.bucket === "review" && item.episodeId ? (
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent">
                        <Columns2 className="size-3.5" aria-hidden="true" />
                        {bt("비교 검수", "Compare review")}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
              {selectedTasks.length === 0 && visibleProjects.length > 0 ? (
                <p className="col-span-full text-sm text-fg-2">{bt("맡은 일 없음", "No tasks")}</p>
              ) : null}
            </div>
            {selectedTasks.length > 8 ? (
              <button type="button" aria-expanded={expandedTasks} onClick={() => setExpandedTasks((open) => !open)}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}>
                {expandedTasks ? bt("할 일 접기", "Show fewer tasks")
                  : formatI18nTemplate(bt("할 일 {v0}건 더 보기", "Show {v0} more tasks"), { v0: selectedTasks.length - 8 })}
              </button>
            ) : null}
            <details className="group/notices mt-3 rounded-xl border border-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden"
                title={bt("읽음 표시는 이 기기에 저장돼요.", "Read marks are stored on this device.")}>
                <Bell className="size-4" aria-hidden="true" />{bt("알림", "Alerts")}
                {unread > 0 ? <ProductionPill tone="danger" className="tabular-nums">{unread}</ProductionPill> : null}
                <ChevronDown className="ml-auto size-4 transition-transform group-open/notices:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <div className="px-3 pb-3">
                <CollabNotificationInbox
                  items={selectedNotices}
                  loading={collabLoading}
                  error={collabError}
                  onOpenItem={onOpenCollabItem}
                  onMarkAllRead={() => onMarkAllCollabRead(selectedNotices)}
                />
              </div>
            </details>
          </div>
          <div className="production-series-list">
            {visibleProjects.map((project) => <SeriesWorkRow project={project} key={project.projectId} />)}
            {visibleProjects.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2 md:col-span-2 xl:col-span-3">
                {bt("맞는 작품 없음", "No matching series")}
              </p>
            ) : null}
          </div>
        </>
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
  const { pathname, search, hash, key: locationKey } = useLocation();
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
  const [collabLoading, setCollabLoading] = useState(false);
  const [collabError, setCollabError] = useState<string | null>(null);
  const [loadedAggregates, setLoadedAggregates] = useState<readonly ProductionProjectAggregate[]>([]);
  const [demoAggregate] = useState(() => openProductionDemoSession());
  const [projectsReloadToken, setProjectsReloadToken] = useState(0);
  const [activeHeroMedia, setActiveHeroMedia] = useState<"audio" | "video" | null>(null);
  // 핀 검수 주소(?cut= 등)로 들어오면 그 체험을 바로 연다.
  const [openPanel, setOpenPanel] = useState<ExtraPanelId | null>(hasCollabDeepLink ? "pins" : qualityToolAnchorId !== null ? "quality" : null);
  // 품질 도구는 처음 열 때 그리고, 닫았다 열어도 쓰던 값이 남게 둔다.
  const [qualityToolsMounted, setQualityToolsMounted] = useState(qualityToolAnchorId !== null);
  const handledReviewAnchor = useRef<{ key: string; target: HTMLElement } | null>(null);
  const scrolledQualityAnchorRef = useRef<string | null>(null);
  // 다시 시도는 새 지연 컴포넌트로 갈아 끼운다. 실패한 lazy는 같은 오류를 캐시해 청크를 다시 받지 않는다.
  const [LazyProductionQualityGapsPanel, setLazyProductionQualityGapsPanel] = useState(createLazyProductionQualityGapsPanel);
  const [qualityToolsLoadAttempt, setQualityToolsLoadAttempt] = useState(0);
  const retryQualityToolsLoad = () => {
    setLazyProductionQualityGapsPanel(createLazyProductionQualityGapsPanel());
    setQualityToolsLoadAttempt((attempt) => attempt + 1);
  };
  const openExtra = (id: ExtraPanelId | null) => {
    setOpenPanel(id);
    if (id === "quality") setQualityToolsMounted(true);
  };
  const selection = selectSeries(projects, parsePortfolioHealthFilterParam(new URLSearchParams(search).get("health")));
  const reviewProjects = projectsLoading || projectsError || collabLoading ? []
    : loadedAggregates.filter((aggregate) => selection.projectIds.has(aggregate.projectId));

  useEffect(() => {
    if (hasCollabDeepLink) setOpenPanel("pins");
  }, [hasCollabDeepLink]);

  // 예전 쪽 안 앵커로 오는 길을 새 자리로 잇는다. 설문·AI 비교는 다른 쪽으로 옮겼다.
  useEffect(() => {
    const moved = MOVED_ANCHORS[hash];
    if (moved) navigate(moved, { replace: true });
  }, [hash, navigate]);

  // 서버 목록 확인이 끝나면 실제 작업함, 오류 안내 또는 예시 중 보이는 곳으로 이동한다.
  useEffect(() => {
    if (hash !== `#${REVIEW_INBOX_ID}`) {
      handledReviewAnchor.current = null;
      return;
    }
    if (projectsLoading) return;
    const handled = handledReviewAnchor.current;
    const target = document.getElementById(REVIEW_INBOX_ID);
    if (handled?.key === locationKey && (handled.target === target || target === null)) return;
    if (!projectsError && projects.length === 0 && openPanel !== "review") {
      setOpenPanel("review");
      return;
    }
    if (!target) return;
    handledReviewAnchor.current = { key: locationKey, target };
    target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  }, [hash, locationKey, openPanel, projectsError, projectsLoading, projects.length]);

  // 해시가 품질 도구 자리로 바뀌면 연다. 사용자가 닫은 뒤에는 해시가 그대로라 다시 열리지 않는다.
  useEffect(() => {
    if (qualityToolAnchorId === null) return;
    setOpenPanel("quality");
    setQualityToolsMounted(true);
  }, [hash, qualityToolAnchorId]);

  // 늦게 실리는 패널이 그려진 뒤 그 자리로 한 번만 간다. 키보드 초점도 함께 옮긴다.
  useEffect(() => {
    if (qualityToolAnchorId === null) {
      scrolledQualityAnchorRef.current = null;
      return;
    }
    if (openPanel !== "quality" || !qualityToolsMounted || scrolledQualityAnchorRef.current === hash) return;
    const scrollToAnchor = (): boolean => {
      const target = document.getElementById(qualityToolAnchorId);
      if (!target) return false;
      scrolledQualityAnchorRef.current = hash;
      target.scrollIntoView({ block: "start" });
      target.focus({ preventScroll: true });
      return true;
    };
    if (scrollToAnchor()) return;
    const observer = new MutationObserver(() => {
      if (!scrollToAnchor()) return;
      observer.disconnect();
      window.clearTimeout(timeout);
    });
    const timeout = window.setTimeout(() => observer.disconnect(), 5000);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [hash, openPanel, qualityToolAnchorId, qualityToolsLoadAttempt, qualityToolsMounted]);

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
      setCollabError(null);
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
      setCollabError(results.some((result) => result.status === "rejected")
        ? bt("일부 작품의 협업 알림을 불러오지 못했어요. 아래 목록이 완전하지 않을 수 있어요. 페이지를 새로고침해 다시 확인해 주세요.", "Some series' collaboration notices could not be loaded, so the list below may be incomplete. Refresh the page to check again.")
        : null);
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

  const locale = bt("ko", "en") === "ko" ? "ko" : "en";
  const today = new Date();
  const hasProjects = Boolean(userId) && !projectsLoading && !projectsError && projects.length > 0;
  const selectedTasks = inboxItems.filter((item) => selection.projectIds.has(item.projectId));
  const wallPages = hasProjects
    ? wallFromTasks(selectedTasks, locale)
    : userId && (projectsLoading || projectsError) ? [] : exampleWall(demoAggregate.episodes, demoAggregate.title, today, locale);
  const wallIsExample = !userId || (!projectsLoading && !projectsError && projects.length === 0);

  const handleCopyPortfolioUrl = async () => {
    const health = selection.filter;
    const query = health === "all" ? "" : new URLSearchParams({ health }).toString();
    await copyText(`${window.location.origin}${pathname}${query ? `?${query}` : ""}`);
  };
  const handleExportPortfolioCsv = () => {
    downloadProductionPortfolioCsv("toonstudio-production-portfolio.csv", buildProductionPortfolioCsv(selection.visible, selectedTasks));
  };

  const more: MoreItem[] = [
    { label: bt("새 작품 시작", "New work"), icon: Plus, to: "/create" },
    { label: bt("예시 작품", "Sample series"), icon: BookOpen, to: `${SAMPLE_BASE}/overview` },
    ...(directoryMode ? [] : [{ label: bt("팀 프로젝트 찾기", "Find team projects"), icon: Users, to: "/production/projects" }]),
    ...(hasProjects ? [
      { label: bt("목록 주소 복사", "Copy list link"), icon: Link2, onSelect: () => void handleCopyPortfolioUrl() },
      { label: bt("목록과 할 일 받기 (CSV)", "Download series and tasks (CSV)"), icon: Download, onSelect: handleExportPortfolioCsv, disabled: selection.visible.length === 0 },
    ] : []),
  ];

  const reviewSlot = userId && reviewProjects.length > 0 ? (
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
    />
  ) : userId && (projectsLoading || projectsError || projects.length > 0) ? null : (
    <div id={openPanel === "review" ? REVIEW_INBOX_ID : undefined} data-review-inbox-example tabIndex={-1} className="scroll-mt-24 space-y-2">
      <ProductionSampleBadge label={bt("예시", "Example")} />
      <ProductionMyReviewTriageSection aggregates={[demoAggregate]} roleLens="art" showProjectTitle />
    </div>
  );
  // 현황·검수·핀 검수는 펼칠 때만 그린다. 제작 흐름은 숨긴 채 두어 쪽 안 링크가 유지된다.
  const panels: ExtraPanel[] = [
    ...(hasProjects && selection.visible.length > 0 ? [{
      id: "overview" as const, icon: BarChart3, label: bt("현황", "Status"),
      content: <ProductionLandingOverview projects={selection.visible} inboxItems={selectedTasks} />,
      mountWhenOpen: true,
    }] : []),
    ...(reviewSlot ? [{ id: "review" as const, icon: ClipboardCheck, label: bt("검수", "Review"), content: reviewSlot }] : []),
    { id: "pins", icon: MapPin, label: bt("핀 검수", "Pin review"), content: <ProductionGrandAtelierCollabHub />, mountWhenOpen: true },
    {
      id: "flow", icon: Workflow, label: bt("제작 흐름", "How it flows"),
      content: <><ProductionVisualFlowBoard /><ProductionModuleVisualGrid /></>,
    },
    {
      id: "quality", icon: SlidersHorizontal, label: bt("품질 도구", "Quality tools"),
      content: qualityToolsMounted ? (
        <QualityToolsPanelErrorBoundary onRetry={retryQualityToolsLoad}>
          <Suspense fallback={<p role="status" className="flex min-h-11 items-center px-1 text-xs text-fg-2">{bt("불러오는 중", "Loading")}</p>}>
            <LazyProductionQualityGapsPanel userId={userId} />
          </Suspense>
        </QualityToolsPanelErrorBoundary>
      ) : null,
    },
  ];

  const action = userId
    ? <ProductionCreateProjectEntry actorId={userId} first={!hasProjects} />
    : (
      <button type="button" className="scene-action" data-tone="fill"
        onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "production-landing", mode: "login" })}>
        <LogIn size={20} aria-hidden="true" />{bt("로그인", "Sign in")}
      </button>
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
      <div className="production-home mx-auto max-w-[90rem] px-4 py-4 sm:px-6 lg:px-8">
        <header className="production-home__head">
          <h1 className="production-home__title">{directoryMode ? bt("팀 프로젝트", "Team projects") : bt("연재 관리", "Series")}</h1>
          {wallIsExample ? <ProductionSampleBadge label={bt("예시", "Sample")} /> : null}
          <MoreMenu label={bt("더보기", "More")} items={more} icon={MoreHorizontal} />
          <PageExtrasDock />
        </header>
        {/* 폰에서는 엄지가 닿도록 벽 아래로 내려간다. */}
        <div className="production-home__action">{action}</div>
        <ProductionManuscriptWall
          pages={wallPages}
          releases={hasProjects ? wallReleases(selection.visible) : []}
          today={today}
          example={wallIsExample}
          owner={hasProjects ? userId : null}
          className="production-home__wall"
        />
        <div className="production-home__rest">
          <AtelierPageVisualHero
            testId="production-landing-visual-hero"
            imageSrc={PRODUCTION_HERO.src}
            imageAlt={bt(PRODUCTION_HERO.altKo, PRODUCTION_HERO.altEn)}
            eyebrow={bt(PRODUCTION_HERO.eyebrowKo, PRODUCTION_HERO.eyebrowEn)}
            title={bt(PRODUCTION_HERO.titleKo, PRODUCTION_HERO.titleEn)}
            subtitle={bt(PRODUCTION_HERO.subtitleKo, PRODUCTION_HERO.subtitleEn)}
            chips={PRODUCTION_HERO.chips.map((chip) => ({
              label: bt(chip.labelKo, chip.labelEn),
              value: bt(chip.valueKo, chip.valueEn),
            }))}
            disclosureLabel={bt("연재 운영 오디오 · 팀 협업 동영상 브리핑", "Production audio & team video briefing")}
            disclosureCount={2}
          >
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={activeHeroMedia === "audio"}
                onClick={() => setActiveHeroMedia((prev) => (prev === "audio" ? null : "audio"))}
                className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "audio" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
              >
                <Headphones size={14} aria-hidden="true" />
                <span>{bt(PRODUCTION_AUDIO_GUIDE.titleKo, PRODUCTION_AUDIO_GUIDE.titleEn)}</span>
              </button>
              <button
                type="button"
                aria-pressed={activeHeroMedia === "video"}
                onClick={() => setActiveHeroMedia((prev) => (prev === "video" ? null : "video"))}
                className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "video" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
              >
                <Film size={14} aria-hidden="true" />
                <span>{bt(`${PRODUCTION_VIDEO_OVERVIEW.titleKo} (${PRODUCTION_VIDEO_OVERVIEW.durationLabel})`, `${PRODUCTION_VIDEO_OVERVIEW.titleEn} (${PRODUCTION_VIDEO_OVERVIEW.durationLabel})`)}</span>
              </button>
            </div>
            {activeHeroMedia === "audio" ? (
              <div className="rounded-xl border border-line bg-card p-2.5">
                <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                  {bt(PRODUCTION_AUDIO_GUIDE.titleKo, PRODUCTION_AUDIO_GUIDE.titleEn)} · {bt(PRODUCTION_AUDIO_GUIDE.badgeKo, PRODUCTION_AUDIO_GUIDE.badgeEn)}
                </p>
                <audio controls preload="none" src={PRODUCTION_AUDIO_GUIDE.src} aria-label={bt(PRODUCTION_AUDIO_GUIDE.titleKo, PRODUCTION_AUDIO_GUIDE.titleEn)} className="w-full">
                  <track kind="captions" src={PRODUCTION_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
                </audio>
              </div>
            ) : null}
            {activeHeroMedia === "video" ? (
              <div className="rounded-xl border border-line bg-card p-2.5">
                <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                  {bt(PRODUCTION_VIDEO_OVERVIEW.titleKo, PRODUCTION_VIDEO_OVERVIEW.titleEn)} · {bt(PRODUCTION_VIDEO_OVERVIEW.badgeKo, PRODUCTION_VIDEO_OVERVIEW.badgeEn)}
                </p>
                <video controls playsInline preload="none" poster={PRODUCTION_VIDEO_OVERVIEW.posterSrc} src={PRODUCTION_VIDEO_OVERVIEW.videoSrc} aria-label={bt(PRODUCTION_VIDEO_OVERVIEW.titleKo, PRODUCTION_VIDEO_OVERVIEW.titleEn)} className="aspect-video w-full rounded-lg bg-panel object-cover">
                  <track kind="captions" src={PRODUCTION_VIDEO_CAPTIONS_SRC} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
                </video>
              </div>
            ) : null}
          </AtelierPageVisualHero>
        </div>
        {userId ? (
          <div className="production-home__rest"><PortfolioSection
            projects={projects}
            selection={selection}
            inboxItems={inboxItems}
            loading={projectsLoading}
            error={projectsError}
            onRetry={() => setProjectsReloadToken((token) => token + 1)}
            collabItems={collabItems}
            collabLoading={collabLoading}
            collabError={collabError}
            onOpenCollabItem={handleOpenCollabItem}
            onMarkAllCollabRead={handleMarkAllCollabRead}
          /></div>
        ) : null}
        <div className="production-home__rest"><ProductionLandingExtras panels={panels} open={openPanel} onOpen={openExtra} /></div>
      </div>
    </div>
  );
}
