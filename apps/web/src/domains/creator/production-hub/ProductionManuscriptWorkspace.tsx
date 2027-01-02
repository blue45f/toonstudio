import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Clock3,
  Copy,
  Eye,
  Gauge,
  GitBranch,
  History,
  Keyboard,
  Layers3,
  Link2,
  LoaderCircle,
  LockKeyhole,
  MessageSquare,
  RefreshCcw,
  Compass,
  UploadCloud,
} from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./production-hub-i18n";
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { getApiErrorMessage, httpStatus } from "@/platform/api";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import {
  getStudioProjectByWork,
  listStudioArtifactRevisions,
  listStudioReviews,
} from "../project-graph/studio-project-graph-client";
import type {
  StudioProjectRecord,
  StudioReviewSummary,
  StudioRevisionRecord,
} from "../project-graph/studio-project-graph-contract";
import { StudioProjectVersionStackPanel } from "../project-graph/StudioProjectVersionStackPanel";
import { StudioProjectAssistantPanel } from "../studio-shell/StudioProjectAssistantPanel";
import {
  studioVirtualSpaceReviewHref,
  type StudioVirtualSpaceReviewSubject,
} from "../virtual-space/studio-virtual-space-review-invitation";
import {
  buildProductionManuscriptActivity,
  buildProductionManuscriptProcesses,
  productionManuscriptMetrics,
  type ProductionManuscriptProcess,
} from "./production-manuscript-model";
import { EpisodeStageHandoffSection } from "./EpisodeStageHandoffSection";
import { ProductionFold } from "./ProductionFold";
import { ProductionSceneFigure } from "./ProductionSceneFigure";
import { ProductionManuscriptDeliveryHub } from "./ProductionManuscriptDeliveryHub";
import { buildProductionReviewCandidates } from "./production-manuscript-competitive-model";
import type { ProductionClientCommand } from "./production-api";
import { ProductionManuscriptLifecyclePanel } from "./ProductionManuscriptLifecyclePanel";
import { ProductionManuscriptSnapshotPanel } from "./ProductionManuscriptSnapshotPanel";
import { OneClickVersionShare } from "./OneClickVersionShare";
import { createProductionManuscriptSnapshot } from "./production-manuscript-snapshots";
import { ProductionManuscriptProcessBrowser } from "./ProductionManuscriptProcessBrowser";
import { ProcessCompareLauncher } from "./ProcessCompareBridge";
import {
  isProductionManuscriptFilter,
  isProductionManuscriptLayout,
  isProductionManuscriptSort,
  nextProductionManuscriptProcess,
  productionManuscriptAttention,
  queryProductionManuscriptProcesses,
  type ProductionManuscriptAttentionFilter,
  type ProductionManuscriptLayout,
  type ProductionManuscriptSort,
} from "./production-manuscript-ux";
import { useT } from "@/shared/lib/i18n";

import { Badge, CapabilityList, DemoWorkspace, ProcessNavigator } from "./ProductionManuscriptNavigator";
import { VIEW_ITEMS, episodeLabels, type ManuscriptView } from "./production-manuscript-navigator-catalog";
import { formatProductionShortDateTime } from "./production-format"; import { hubText } from "./production-hub-text"; import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

const ProductionAdoptionCenter = lazyRetry(async () => ({
  default: (await import("./ProductionAdoptionCenter")).ProductionAdoptionCenter,
}), "ProductionAdoptionCenter");
const ProductionEpisodeProcessMatrix = lazyRetry(async () => ({
  default: (await import("./ProductionEpisodeProcessMatrix")).ProductionEpisodeProcessMatrix,
}), "ProductionEpisodeProcessMatrix");
const ProductionFocusedAiWorkflow = lazyRetry(async () => ({
  default: (await import("./ProductionFocusedAiWorkflow")).ProductionFocusedAiWorkflow,
}), "ProductionFocusedAiWorkflow");
const ProductionMultiManuscriptWorkbench = lazyRetry(async () => ({
  default: (await import("./ProductionMultiManuscriptWorkbench")).ProductionMultiManuscriptWorkbench,
}), "ProductionMultiManuscriptWorkbench");
const ProductionPageManifestBuilder = lazyRetry(async () => ({
  default: (await import("./ProductionPageManifestBuilder")).ProductionPageManifestBuilder,
}), "ProductionPageManifestBuilder");
const ProductionQuickExportPanel = lazyRetry(async () => ({
  default: (await import("./ProductionQuickExportPanel")).ProductionQuickExportPanel,
}), "ProductionQuickExportPanel");
const ProductionRolePresetPanel = lazyRetry(async () => ({
  default: (await import("./ProductionRolePresetPanel")).ProductionRolePresetPanel,
}), "ProductionRolePresetPanel");
const ProductionUnifiedManuscriptFlow = lazyRetry(async () => ({
  default: (await import("./ProductionUnifiedManuscriptFlow")).ProductionUnifiedManuscriptFlow,
}), "ProductionUnifiedManuscriptFlow");

interface LoadedManuscriptData {
  readonly project: StudioProjectRecord;
  readonly revisionsByArtifact: Readonly<Record<string, readonly StudioRevisionRecord[]>>;
  readonly reviewsByArtifact: Readonly<Record<string, readonly StudioReviewSummary[]>>;
}

interface ProductionManuscriptWorkspaceProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly canEdit: boolean;
  readonly isDemo: boolean;
  readonly execute?: (command: ProductionClientCommand, message: string) => Promise<void>;
}

function isManuscriptView(value: string | null): value is ManuscriptView {
  return VIEW_ITEMS.some((item) => item.id === value);
}

function blocksManuscriptShortcut(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest(
    "input, textarea, select, [contenteditable='true'], [role='textbox'], "
      + "[data-studio-shortcut-boundary='true'], [aria-modal='true']",
  ));
}

async function copyPlainText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to a selection-based copy for restricted webviews.
  }
  if (typeof document === "undefined") return false;
  const input = document.createElement("textarea");
  input.value = value;
  input.readOnly = true;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    input.remove();
  }
}

function accessLabel(project: StudioProjectRecord): string {
  switch (project.access.role) {
    case "owner": return "소유자";
    case "admin": return "관리자";
    case "editor": return "편집자";
    case "commenter": return "댓글 작성자";
    case "viewer": return "보기 전용";
    default: return "프로젝트 멤버";
  }
}

function reviewTone(status: StudioReviewSummary["status"]): string {
  if (status === "approved") return "border-good/35 bg-good/10 text-good";
  if (status === "changes-requested") return "border-bad/35 bg-bad/10 text-bad";
  if (status === "open") return "border-warn/35 bg-warn/10 text-warn";
  return "border-line bg-raised text-fg-2";
}

function reviewStatusLabel(status: StudioReviewSummary["status"]): string {
  switch (status) {
    case "open": return "검수 중";
    case "changes-requested": return "수정 요청";
    case "approved": return "승인";
    case "rejected": return "반려";
    case "cancelled": return "취소";
  }
}

/** 숫자 하나를 한 줄로. 색은 확인이 필요한 정도를 뜻한다. */
function Metric({ label, value, detail, tone = "neutral" }: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly tone?: "neutral" | "success" | "warning" | "danger";
}) {
  const tones = { neutral: "bg-line-strong", success: "bg-good", warning: "bg-warn", danger: "bg-bad" } as const;
  return <div className="flex min-h-11 items-center gap-3 border-b border-line text-sm" title={detail}>
    <span className={cn("size-2.5 shrink-0 rounded-full", tones[tone])} aria-hidden="true" />
    <dt className="flex-1 text-fg-2">{label}<span className="sr-only"> ({detail})</span></dt>
    <dd className="font-bold tabular-nums text-fg">{value}</dd>
  </div>;
}

function ManuscriptFeatureFallback({ label }: { readonly label: string }) {
  const t = useT();
  return <section
    className="rounded-2xl border border-line bg-card p-5"
    role="status"
    aria-label={t("productionHub.manuscript.loadingAria", { label }, "{label} 불러오는 중")}
  >
    <div className="flex min-h-20 items-center justify-center gap-2 text-sm font-semibold text-fg-2">
      <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      {t("productionHub.manuscript.loadingLabel", { label }, "{label} 불러오는 중…")}
    </div>
  </section>;
}

function ManuscriptWorkspaceSkeleton() {
  const t = useT();
  return <div className="space-y-4" role="status" aria-label={t("productionHub.manuscript.skeletonAria", "원고 운영 화면을 불러오는 중")}>
    <div className="h-11 w-40 rounded-lg bg-raised" />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((index) => <div key={index} className="aspect-[4/5] rounded-xl bg-raised" />)}
    </div>
    <span className="sr-only">{t("productionHub.manuscript.skeletonStatus", "ProjectGraph에서 원고, 버전, 검수 이력을 불러오고 있어요.")}</span>
  </div>;
}

function reviewSubject(
  data: LoadedManuscriptData,
  process: ProductionManuscriptProcess,
  review: StudioReviewSummary,
): StudioVirtualSpaceReviewSubject | null {
  const revision = process.revisions.find((candidate) => candidate.id === review.revisionId);
  if (!revision || revision.kind !== "review-snapshot") return null;
  return {
    schemaVersion: 1,
    projectId: data.project.id,
    workId: data.project.workId,
    artifactId: process.artifact.id,
    reviewId: review.id,
    revisionId: revision.id,
    rootGraphHash: revision.rootGraphHash,
  };
}

function reviewHref(
  data: LoadedManuscriptData,
  process: ProductionManuscriptProcess,
  review: StudioReviewSummary,
): string {
  const subject = reviewSubject(data, process, review);
  if (!subject) {
    const query = new URLSearchParams({ view: "versions", artifact: process.artifact.id });
    return `/studio/p/${encodeURIComponent(data.project.workId)}/review?${query.toString()}`;
  }
  return studioVirtualSpaceReviewHref(subject);
}

function processEditorHref(
  workId: string,
  process: ProductionManuscriptProcess | null,
): string {
  const surface = process?.processType === "text" ? "comic" : "canvas";
  const query = new URLSearchParams();
  if (process) {
    query.set("artifact", process.artifact.id);
    const episodeId = process.artifact.scope.episodeId;
    if (episodeId) query.set("episode", episodeId);
  }
  const suffix = query.toString();
  return `/studio/work/${encodeURIComponent(workId)}/${surface}${suffix ? `?${suffix}` : ""}`;
}

export function ProductionManuscriptWorkspace({ aggregate, canEdit, isDemo, execute }: ProductionManuscriptWorkspaceProps) {
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<LoadedManuscriptData | null>(null);
  const [loading, setLoading] = useState(!isDemo);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const generation = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const patchSearch = useCallback((patch: Readonly<Record<string, string | null>>) => {
    setCopyStatus("idle");
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const view = isManuscriptView(searchParams.get("manuscriptView"))
    ? searchParams.get("manuscriptView") as ManuscriptView
    : "processes";
  const filter: ProductionManuscriptAttentionFilter = isProductionManuscriptFilter(searchParams.get("manuscriptFilter"))
    ? searchParams.get("manuscriptFilter") as ProductionManuscriptAttentionFilter
    : "all";
  const sort: ProductionManuscriptSort = isProductionManuscriptSort(searchParams.get("manuscriptSort"))
    ? searchParams.get("manuscriptSort") as ProductionManuscriptSort
    : "attention";
  const layout: ProductionManuscriptLayout = isProductionManuscriptLayout(searchParams.get("manuscriptLayout"))
    ? searchParams.get("manuscriptLayout") as ProductionManuscriptLayout
    : "cards";
  const query = (searchParams.get("manuscriptQuery") ?? "").slice(0, 120);
  const setView = useCallback((next: ManuscriptView) => patchSearch({ manuscriptView: next }), [patchSearch]);
  const setFilter = useCallback((next: ProductionManuscriptAttentionFilter) => {
    patchSearch({ manuscriptFilter: next === "all" ? null : next });
  }, [patchSearch]);
  const setSort = useCallback((next: ProductionManuscriptSort) => {
    patchSearch({ manuscriptSort: next === "attention" ? null : next });
  }, [patchSearch]);
  const setLayout = useCallback((next: ProductionManuscriptLayout) => {
    patchSearch({ manuscriptLayout: next === "cards" ? null : next });
  }, [patchSearch]);
  const setQuery = useCallback((next: string) => {
    patchSearch({ manuscriptQuery: next ? next.slice(0, 120) : null });
  }, [patchSearch]);

  const load = useCallback(async () => {
    if (isDemo) return;
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    setMissing(false);
    try {
      const project = await getStudioProjectByWork(aggregate.workId);
      const pairs: Array<{
        readonly artifactId: string;
        readonly revisions: readonly StudioRevisionRecord[];
        readonly reviews: readonly StudioReviewSummary[];
      }> = [];
      const requestBatchSize = 6;
      for (let offset = 0; offset < project.artifacts.length; offset += requestBatchSize) {
        const batch = await Promise.all(project.artifacts.slice(offset, offset + requestBatchSize).map(async (artifact) => {
          const [revisions, reviews] = await Promise.all([
            listStudioArtifactRevisions(artifact.id),
            listStudioReviews(artifact.id),
          ]);
          return { artifactId: artifact.id, revisions, reviews } as const;
        }));
        pairs.push(...batch);
      }
      if (current !== generation.current) return;
      setData({
        project,
        revisionsByArtifact: Object.fromEntries(pairs.map((entry) => [entry.artifactId, entry.revisions])),
        reviewsByArtifact: Object.fromEntries(pairs.map((entry) => [entry.artifactId, entry.reviews])),
      });
    } catch (cause) {
      if (current !== generation.current) return;
      if (httpStatus(cause) === 404) {
        setMissing(true);
        setData(null);
      } else {
        setError(await getApiErrorMessage(cause, t("productionHub.manuscript.loadFailed", "원고 버전과 검수 데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")));
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [aggregate.workId, isDemo, t]);

  useEffect(() => {
    void load();
    return () => { generation.current += 1; };
  }, [load]);

  const episodeIds = useMemo(() => aggregate.episodes
    .filter((episode) => episode.state !== "cancelled")
    .map((episode) => episode.episodeId), [aggregate.episodes]);
  const requestedEpisode = searchParams.get("episode");
  const episodeId = requestedEpisode && episodeIds.includes(requestedEpisode) ? requestedEpisode : null;

  const allProcesses = useMemo(() => data ? buildProductionManuscriptProcesses({
    project: data.project,
    revisionsByArtifact: data.revisionsByArtifact,
    reviewsByArtifact: data.reviewsByArtifact,
    episodeId: null,
  }) : [], [data]);
  const processes = useMemo(() => episodeId
    ? allProcesses.filter((process) => process.artifact.scope.episodeId === episodeId)
    : allProcesses, [allProcesses, episodeId]);
  const reviewCandidates = useMemo(() => data
    ? buildProductionReviewCandidates(data.project, allProcesses, episodeLabels(aggregate))
    : [], [aggregate, allProcesses, data]);
  const metrics = useMemo(() => productionManuscriptMetrics(processes), [processes]);
  const activities = useMemo(() => buildProductionManuscriptActivity(processes), [processes]);
  const visibleProcesses = useMemo(() => queryProductionManuscriptProcesses(processes, {
    query,
    filter,
    sort,
  }), [filter, processes, query, sort]);
  const priorityProcesses = useMemo(() => queryProductionManuscriptProcesses(processes, {
    query: "",
    filter: "all",
    sort: "attention",
  }), [processes]);
  const requestedArtifact = searchParams.get("artifact");
  const exactRequestedProcess = requestedArtifact
    ? processes.find((process) => process.artifact.id === requestedArtifact) ?? null
    : null;
  const selectedProcess = requestedArtifact
    ? exactRequestedProcess
    : priorityProcesses[0] ?? null;
  const requestedReviewId = searchParams.get("manuscriptReview");
  const selectedReview = requestedReviewId
    ? exactRequestedProcess?.reviews.find((review) => review.id === requestedReviewId) ?? null
    : selectedProcess?.reviews[0] ?? null;
  const selectedReviewCandidate = selectedProcess && selectedReview
    ? reviewCandidates.find((candidate) => candidate.artifactId === selectedProcess.artifact.id
      && candidate.id === selectedReview.id) ?? null
    : null;
  const requestedReviewMissing = Boolean(requestedReviewId && selectedReview === null);
  const browserSelectedProcess = visibleProcesses.find((process) => process.artifact.id === requestedArtifact)
    ?? visibleProcesses[0]
    ?? null;
  const priorityProcess = priorityProcesses[0] ?? null;
  const priorityAttention = priorityProcess ? productionManuscriptAttention(priorityProcess) : null;

  const selectProcess = useCallback((process: ProductionManuscriptProcess, nextView?: ManuscriptView) => {
    patchSearch({ artifact: process.artifact.id, manuscriptReview: null, manuscriptView: nextView ?? view });
  }, [patchSearch, view]);
  const selectReview = useCallback((reviewId: string) => {
    if (!selectedProcess) return;
    patchSearch({
      artifact: selectedProcess.artifact.id,
      manuscriptReview: reviewId,
    });
  }, [patchSearch, selectedProcess]);
  const resetBrowser = useCallback(() => {
    patchSearch({ manuscriptQuery: null, manuscriptFilter: null });
  }, [patchSearch]);
  const copyCurrentView = useCallback(async () => {
    if (typeof window === "undefined") return;
    setCopyStatus(await copyPlainText(window.location.href) ? "copied" : "error");
  }, []);
  const takeHeaderSnapshot = useCallback(() => {
    const target = selectedProcess;
    const head = target?.headRevision;
    if (!target || !head) return;
    createProductionManuscriptSnapshot(target.artifact.id, {
      revisionId: head.id,
      rootGraphHash: head.rootGraphHash,
      revisionKind: head.kind,
      revisionMessage: head.message,
    });
    patchSearch({ manuscriptView: "versions", artifact: target.artifact.id, manuscriptReview: null });
  }, [patchSearch, selectedProcess]);
  const chooseEpisode = useCallback((nextEpisodeId: string | null) => {
    patchSearch({ episode: nextEpisodeId, artifact: null });
  }, [patchSearch]);

  useEffect(() => {
    if (copyStatus === "idle") return undefined;
    const timeout = window.setTimeout(() => setCopyStatus("idle"), 2_400);
    return () => window.clearTimeout(timeout);
  }, [copyStatus]);

  useEffect(() => {
    if (requestedEpisode && !episodeIds.includes(requestedEpisode)) {
      patchSearch({ episode: null, artifact: null });
    }
  }, [episodeIds, patchSearch, requestedEpisode]);

  useEffect(() => {
    if (!data || !requestedArtifact || requestedReviewId) return;
    if (!processes.some((process) => process.artifact.id === requestedArtifact)) {
      patchSearch({ artifact: null });
    }
  }, [data, patchSearch, processes, requestedArtifact, requestedReviewId]);

  useEffect(() => {
    if (view !== "processes" || !browserSelectedProcess || typeof window === "undefined") return undefined;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(
        "manuscript-process-" + browserSelectedProcess.artifact.id,
      );
      if (!target || typeof target.scrollIntoView !== "function") return;
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      target.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [browserSelectedProcess, view]);

  useEffect(() => {
    if (isDemo || typeof window === "undefined") return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || blocksManuscriptShortcut(event.target)
        || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") {
        setShortcutsOpen(false);
        return;
      }
      if (event.repeat && (event.key === "?" || /^[1-9]$/u.test(event.key)
        || event.key.toLowerCase() === "g")) return;
      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen((current) => !current);
        return;
      }
      if (/^[1-9]$/u.test(event.key)) {
        event.preventDefault();
        setView(VIEW_ITEMS[Number(event.key) - 1].id);
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        setView("processes");
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
        return;
      }
      if (event.key.toLowerCase() === "g" && view === "processes") {
        event.preventDefault();
        setLayout(layout === "cards" ? "matrix" : "cards");
        return;
      }
      if ((event.key.toLowerCase() === "j" || event.key.toLowerCase() === "k")
        && view === "processes" && visibleProcesses.length > 0) {
        event.preventDefault();
        const process = nextProductionManuscriptProcess(
          visibleProcesses,
          browserSelectedProcess?.artifact.id ?? null,
          event.key.toLowerCase() === "j" ? 1 : -1,
        );
        if (process) selectProcess(process, "processes");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [browserSelectedProcess?.artifact.id, isDemo, layout, selectProcess, setLayout, setView, view, visibleProcesses]);

  if (isDemo) return <DemoWorkspace aggregate={aggregate} />;

  if (loading && !data) return <ManuscriptWorkspaceSkeleton />;

  if (missing) return <div>
    <section className="grid justify-items-center gap-4 py-6 text-center">
      <ProductionSceneFigure scene="slidesort" />
      <h3 className="text-lg font-bold text-fg">{hubText("Studio에 원고를 저장하면 여기에 이어져요")}</h3>
      <Link to={`/studio/work/${encodeURIComponent(aggregate.workId)}/canvas`} className={buttonClass({ variant: "outline", className: "min-h-11" })}><UploadCloud className="size-4" aria-hidden="true" />{hubText("Studio에서 원고 저장")}</Link>
    </section>
    <CapabilityList aggregate={aggregate} />
  </div>;

  if (error || !data) return <section className="rounded-3xl border border-bad/35 bg-bad/10 p-5" role="alert"><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 size-5 text-bad" aria-hidden="true" /><div><h2 className="font-semibold text-fg">{t("productionHub.manuscript.cannotOpen", "원고 운영 화면을 열 수 없어요")}</h2><p className="mt-1 text-sm text-fg-2">{error ?? t("productionHub.manuscript.noProjectData", "프로젝트 데이터가 없어요.")}</p><button type="button" onClick={() => void load()} className={cn(buttonClass({ variant: "outline", size: "sm" }), "mt-3")}><RefreshCcw className="size-4" aria-hidden="true" />{t("productionHub.manuscript.reload", "다시 불러오기")}</button></div></div></section>;

  const projectHref = `/studio/p/${encodeURIComponent(data.project.workId)}`;
  const labels = episodeLabels(aggregate);
  const activeView = VIEW_ITEMS.find((item) => item.id === view) ?? VIEW_ITEMS[0];
  const editorHref = processEditorHref(data.project.workId, selectedProcess);
  const defaultEditorHref = processEditorHref(data.project.workId, null);
  const canEditProject = canEdit && data.project.access.edit;
  const selectedReviewSubject = selectedProcess && selectedReview
    ? reviewSubject(data, selectedProcess, selectedReview)
    : null;
  const selectedExternalReviewHref = selectedProcess && selectedReview
    ? reviewHref(data, selectedProcess, selectedReview)
    : null;
  const openLifecycleDestination = (destination: "versions" | "feedback" | "delivery" | "workbench") => {
    if (destination === "workbench") {
      patchSearch({
        manuscriptView: "workbench",
        compareActive: selectedReview?.id ?? null,
        compareReviews: selectedReview?.id ?? null,
      });
      return;
    }
    if (!selectedProcess) return;
    selectProcess(selectedProcess, destination);
  };

  return <div
    className={cn(
      "min-w-0 max-w-full space-y-4 overflow-x-hidden",
      "max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11",
      "max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11",
      "max-lg:[&_input:not([type=checkbox]):not([type=radio]):not([type=range])]:min-h-11",
      "max-lg:[&_select]:min-h-11",
    )}
    data-production-manuscript-workspace=""
    aria-busy={loading || undefined}
  >
    {/* 단계 인계: 회차가 지정된 진입(회차 룸 딥링크 등)에서는 작화 시작 화면 상단에
        앞 단계(기획·콘티) 산출을 자동 인용한다. 회차 맥락이 없으면 마운트하지 않는다. */}
    {episodeId ? (
      <EpisodeStageHandoffSection aggregate={aggregate} episodeId={episodeId} targetStage="art" />
    ) : null}
    <section aria-labelledby="manuscript-workspace-title">
      <h3 id="manuscript-workspace-title" className="sr-only">{hubText("공정별 원고, 버전, 피드백")}</h3>
      <div className="flex items-center gap-2">
        <MoreMenu
          label={`${activeView.label}, ${hubText("원고 운영 보기")}`}
          text={activeView.label}
          items={VIEW_ITEMS.map(({ id, label, icon }) => ({ id, label, icon, active: id === view, onSelect: () => setView(id) }))}
        />
        <MoreMenu
          label={`${episodeId ? labels[episodeId] ?? episodeId : hubText("전체 회차")}, ${hubText("회차")}`}
          text={episodeId ? (labels[episodeId] ?? episodeId).split(" · ")[0] : hubText("전체 회차")}
          items={[
            { id: "all", label: hubText("전체 회차"), active: episodeId === null, onSelect: () => chooseEpisode(null) },
            ...episodeIds.map((id) => ({ id, label: labels[id] ?? id, active: id === episodeId, onSelect: () => chooseEpisode(id) })),
          ]}
        />
        {loading ? <LoaderCircle className="size-4 animate-spin text-fg-3 motion-reduce:animate-none" aria-label={hubText("동기화 중")} /> : null}
        <span className="ms-auto text-xs text-fg-3" role="status" aria-live="polite">
          {copyStatus === "copied"
            ? hubText("화면 링크 복사됨")
            : copyStatus === "error"
              ? t("productionHub.common.copyFailed", "복사하지 못했어요. 직접 복사해 주세요.")
              : ""}
        </span>
        <MoreMenu label={hubText("원고 메뉴")} className="-me-2" items={[
          ...(canEditProject ? [{ id: "edit", label: hubText("원고 작업"), icon: UploadCloud, to: editorHref }] : []),
          ...(canEditProject && selectedProcess?.headRevision ? [{ id: "snapshot", label: hubText("스냅샷 저장"), icon: Camera, onSelect: takeHeaderSnapshot }] : []),
          { id: "project", label: hubText("Studio 프로젝트"), icon: Link2, to: `${projectHref}/overview` },
          { id: "refresh", label: hubText("새로고침"), icon: RefreshCcw, disabled: loading, onSelect: () => void load() },
          { id: "copy", label: hubText("현재 화면 링크 복사"), icon: Copy, onSelect: () => void copyCurrentView() },
          { id: "keys", label: hubText("단축키"), icon: Keyboard, active: shortcutsOpen, onSelect: () => setShortcutsOpen((current) => !current) },
        ]} />
      </div>
      {shortcutsOpen ? <div id="manuscript-shortcuts" className="mt-3 rounded-xl bg-raised p-4" role="region" aria-label={hubText("원고 운영 단축키")}>
          <div className="grid gap-2 text-xs text-fg-2 sm:grid-cols-2 lg:grid-cols-3">
            <p><kbd className="mr-2 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-fg">1–9</kbd>{hubText("보기 탭 전환")}</p>
            <p><kbd className="mr-2 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-fg">/</kbd>{hubText("원고 검색")}</p>
            <p><kbd className="mr-2 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-fg">J / K</kbd>{hubText("다음·이전 공정")}</p>
            <p><kbd className="mr-2 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-fg">G</kbd>{hubText("카드·한눈 보기")}</p>
            <p><kbd className="mr-2 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-fg">?</kbd>{hubText("도움말 열기")}</p>
            <p><kbd className="mr-2 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-fg">Esc</kbd>{hubText("도움말 닫기")}</p>
          </div>
        </div> : null}
      {priorityProcess && priorityAttention ? <button type="button" className="production-row mt-2" onClick={() => selectProcess(priorityProcess, priorityAttention.recommendedView)}>
        <span className={cn("size-2.5 rounded-full", { danger: "bg-bad", warning: "bg-warn", success: "bg-good", neutral: "bg-line-strong" }[priorityAttention.level])} aria-hidden="true" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{priorityProcess.artifact.title}</span>
          <span className="block truncate text-xs text-fg-3">
              {priorityAttention.kind === "required-feedback"
                ? formatI18nTemplate(hubText("{v0}개 필수 수정을 해결해야 승인할 수 있어요."), { v0: priorityProcess.openRequiredFeedbackCount })
                : priorityAttention.kind === "in-review"
                  ? formatI18nTemplate(hubText("{v0}건의 검수 결과를 확인하세요."), { v0: priorityProcess.openReviewCount })
                  : priorityAttention.kind === "missing-final"
                    ? priorityProcess.hasUnapprovedChanges
                      ? hubText("승인된 FINAL 이후 HEAD가 변경됐어요. 기존 FINAL은 유지하고 새 작업본을 다시 제출하세요.")
                      : hubText("현재 작업본은 있지만 승인 기준 FINAL이 지정되지 않았어요.")
                    : priorityProcess.lifecyclePhase === "released"
                      ? hubText("승인 원본의 전달·게시 기록이 있어요. 수신과 출력 이력을 확인하세요.")
                      : hubText("필수 수정 없이 승인된 FINAL이 준비됐어요. 공유·전달 조건을 확인하세요.")}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-accent">{priorityAttention.actionLabel}<ArrowRight className="size-4" aria-hidden="true" /></span>
      </button> : null}
      <ProductionFold icon={Gauge} label={hubText("원고 상황")} count={metrics.processCount} testId="manuscript-status">
        <p className="mb-1 text-xs text-fg-3">{accessLabel(data.project)}</p>
        <dl className="grid gap-x-8 md:grid-cols-2">
          <Metric
            label={hubText("FINAL · 승인 기준")}
            value={`${metrics.approvedProcessCount}/${metrics.processCount || 0}`}
            detail={formatI18nTemplate(hubText("{v0}개 불변 revision · 텍스트 {v1}"), { v0: metrics.versionCount, v1: metrics.textProcessCount })}
            tone={metrics.approvedProcessCount === metrics.processCount && metrics.processCount > 0 ? "success" : "neutral"}
          />
          <Metric
            label={hubText("전달 준비")}
            value={String(metrics.readyToDeliverProcessCount)}
            detail={formatI18nTemplate(hubText("RELEASE {v0} · FINAL 이후 변경 {v1}"), { v0: metrics.releasedProcessCount, v1: metrics.unapprovedChangeCount })}
            tone={metrics.unapprovedChangeCount > 0 ? "warning" : metrics.readyToDeliverProcessCount > 0 || metrics.releasedProcessCount > 0 ? "success" : "neutral"}
          />
          <Metric
            label={hubText("진행 검수")}
            value={String(metrics.openReviewCount)}
            detail={hubText("열린 검수본")}
            tone={metrics.openReviewCount > 0 ? "warning" : "success"}
          />
          <Metric
            label={hubText("필수 수정")}
            value={String(metrics.openRequiredFeedbackCount)}
            detail={hubText("승인 전 해결 필요")}
            tone={metrics.openRequiredFeedbackCount > 0 ? "danger" : "success"}
          />
        </dl>
      </ProductionFold>
    </section>

    {view === "processes" ? <div
      id="manuscript-panel-processes"
      role="tabpanel"
      aria-label={activeView.label}
      className="min-w-0 max-w-full space-y-4"
    >
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ProcessCompareLauncher processes={allProcesses} />
      </div>
      <Suspense fallback={<ManuscriptFeatureFallback label={hubText("회차·공정 매트릭스")} />}>
        <ProductionEpisodeProcessMatrix
          aggregate={aggregate}
          processes={allProcesses}
          canEdit={canEditProject}
          isDemo={isDemo}
          execute={execute}
          onOpenProcess={(process, destination) => selectProcess(process, destination)}
        />
      </Suspense>
      {browserSelectedProcess ? <ProductionFold icon={GitBranch} label={hubText("고른 공정의 흐름")} testId="manuscript-lifecycle">
        <ProductionManuscriptLifecyclePanel
          process={browserSelectedProcess}
          compact
          onOpen={(destination) => selectProcess(browserSelectedProcess, destination)}
        />
      </ProductionFold> : null}
      {processes.length > 0 ? <ProductionManuscriptProcessBrowser
        processes={processes}
        visibleProcesses={visibleProcesses}
        selectedProcessId={browserSelectedProcess?.artifact.id ?? null}
        query={query}
        filter={filter}
        sort={sort}
        layout={layout}
        searchRef={searchInputRef}
        projectHref={projectHref}
        editorHref={editorHref}
        onQueryChange={setQuery}
        onFilterChange={setFilter}
        onSortChange={setSort}
        onLayoutChange={setLayout}
        onOpenProcess={(process, nextView) => selectProcess(process, nextView)}
        onReset={resetBrowser}
      /> : <section className="rounded-3xl border border-line bg-card p-8 text-center">
        <Layers3 className="mx-auto size-8 text-fg-3" aria-hidden="true" />
        <h2 className="mt-3 font-semibold text-fg">{t("productionHub.manuscript.emptyEpisodeProcesses", "선택한 회차의 공정 원고가 없어요")}</h2>
        <p className="mt-1 text-sm text-fg-2">
          {hubText("Studio 프로젝트에서 대본, 콘티, 작화 문서를 만들면 같은 revision으로 자동 연결돼요.")}
        </p>
        <Link to={`${projectHref}/production?view=documents`} className={buttonClass({ variant: "outline", size: "sm", className: "mt-4" })}>
          {hubText("공정·문서 관리")}{" "}<ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </section>}
    </div> : null}

    {view === "workbench" ? <div
      id="manuscript-panel-workbench"
      role="tabpanel"
      aria-label={activeView.label}
    >
      <Suspense fallback={<ManuscriptFeatureFallback label={hubText("전문 비교 작업대")} />}>
        <ProductionMultiManuscriptWorkbench
          candidates={reviewCandidates}
          preferredReviewId={selectedReview?.id ?? null}
        />
      </Suspense>
    </div> : null}

    {view === "versions" ? <div
      id="manuscript-panel-versions"
      role="tabpanel"
      aria-label={activeView.label}
      className="space-y-4"
    >
      <ProcessNavigator processes={processes} selected={selectedProcess} view="versions" onSelect={selectProcess} />
      {selectedProcess ? <ProductionManuscriptSnapshotPanel
        process={selectedProcess}
        canEdit={canEditProject}
        onChanged={() => void load()}
      /> : null}
      {selectedProcess ? <OneClickVersionShare
        process={selectedProcess}
        canEdit={canEditProject}
        onChanged={() => void load()}
      /> : null}
      {selectedProcess ? <ProductionManuscriptLifecyclePanel process={selectedProcess} onOpen={openLifecycleDestination} /> : null}
      <Suspense fallback={<ManuscriptFeatureFallback label={hubText("페이지 버전 조립")} />}>
        <ProductionPageManifestBuilder
          projectId={data.project.id}
          workId={data.project.workId}
          targetProcess={selectedProcess}
          editorHref={editorHref}
          candidates={reviewCandidates}
          canEdit={canEditProject}
        />
      </Suspense>
      <StudioProjectVersionStackPanel projectId={data.project.workId} locale="ko" />
    </div> : null}

    {view === "feedback" ? <div
      id="manuscript-panel-feedback"
      role="tabpanel"
      aria-label={activeView.label}
      className="space-y-4"
    >
      <ProcessNavigator processes={processes} selected={selectedProcess} view="feedback" onSelect={selectProcess} />
      <section className="rounded-3xl border border-line bg-card p-4 sm:p-6" aria-labelledby="manuscript-feedback-title">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 id="manuscript-feedback-title" className="text-xl font-semibold text-fg">{hubText("고정 원고 피드백")}</h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-fg-2">
              {hubText("검수본 선택, 페이지·컷 위치 주석, 개인 초안 묶음 발행, 담당자·기한, 수정 버전 연결, 비교와 승인까지 한 흐름에서 처리해요. 최신 HEAD로 자동 바꾸지 않아요.")}
            </p>
          </div>
          {canEditProject ? <Link to={editorHref} className={buttonClass({ size: "sm" })}>
            <UploadCloud className="size-4" aria-hidden="true" />{" "}{hubText("검수본 만들기")}
          </Link> : null}
        </div>
        {requestedReviewMissing && !selectedProcess ? <div className="mt-5 rounded-2xl border border-warn/35 bg-warn/10 p-6" role="alert">
          <h3 className="font-semibold text-fg">{t("productionHub.manuscript.reviewPairNotFound", "요청한 원고·검수본 조합을 찾을 수 없어요")}</h3>
          <p className="mt-1 text-sm leading-6 text-fg-2">{hubText("다른 공정이나 검수본으로 자동 대체하지 않았어요. 원고 공정 목록에서 확인할 대상을 다시 선택하세요.")}</p>
          <button
            type="button"
            data-manuscript-touch-target=""
            onClick={() => patchSearch({
              artifact: null,
              manuscriptReview: null,
              manuscriptView: "processes",
            })}
            className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}
          >
            {hubText("원고 공정 다시 선택")}
          </button>
        </div> : selectedProcess && selectedProcess.reviews.length > 0 ? <div className="mt-5 grid gap-4 xl:grid-cols-[18rem_minmax(0,1fr)]">
          <aside className="rounded-2xl border border-line bg-panel p-3" aria-label={hubText("검수본 선택")}>
            <div className="flex items-center justify-between gap-2 px-1">
              <h3 className="text-sm font-semibold text-fg">{hubText("검수 이력")}</h3>
              <Badge className="border-line bg-card text-fg-3">{formatI18nTemplate(hubText("{v0}건"), { v0: selectedProcess.reviews.length })}</Badge>
            </div>
            <div className="mt-3 space-y-2">
              {selectedProcess.reviews.map((review) => {
                const active = selectedReview?.id === review.id;
                return <article key={review.id} className={cn(
                  "rounded-xl border p-3",
                  active ? "border-accent/60 bg-accent-soft/30" : "border-line bg-card",
                )}>
                  <button
                    type="button"
                    data-manuscript-touch-target=""
                    aria-pressed={active}
                    onClick={() => selectReview(review.id)}
                    className="w-full min-h-11 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={reviewTone(review.status)}>{reviewStatusLabel(review.status)}</Badge>
                      {review.openRequiredCommentCount > 0 ? <Badge className="border-bad/35 bg-bad/10 text-bad"><LockKeyhole className="mr-1 size-3.5" aria-hidden="true" />{formatI18nTemplate(hubText("필수 {v0}"), { v0: review.openRequiredCommentCount })}</Badge> : null}
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm font-semibold text-fg">{review.title}</p>
                    <p className="mt-1 text-xs leading-5 text-fg-3">{formatI18nTemplate(hubText("{v0} · 검토자 {v1}명"), { v0: formatProductionShortDateTime(review.updatedAt), v1: review.reviewerIds.length })}</p>
                  </button>
                  <Link
                    to={reviewHref(data, selectedProcess, review)}
                    aria-label={hubText("고정 검수본 열기")}
                    data-manuscript-touch-target=""
                    className="mt-2 inline-flex min-h-11 items-center gap-1 text-xs font-bold text-accent hover:underline"
                  >
                    {hubText("별도 화면 열기")}{" "}<Eye className="size-3.5" aria-hidden="true" />
                  </Link>
                </article>;
              })}
            </div>
          </aside>
          <div className="min-w-0">
            {requestedReviewMissing ? <div className="rounded-2xl border border-warn/35 bg-warn/10 p-6" role="alert">
              <h3 className="font-semibold text-fg">{t("productionHub.manuscript.pinnedReviewNotFound", "요청한 고정 검수본을 찾을 수 없어요")}</h3>
              <p className="mt-1 text-sm leading-6 text-fg-2">{hubText("다른 검수본이나 최신 HEAD로 자동 대체하지 않았어요. 왼쪽 검수 이력에서 확인할 검수본을 직접 선택하세요.")}</p>
            </div> : selectedReviewCandidate ? <div className="rounded-2xl border border-accent/30 bg-accent-soft/15 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-accent">SELECTED REVIEW</p>
              <h3 className="mt-2 text-lg font-semibold text-fg">{selectedReviewCandidate.review.title}</h3>
              <p className="mt-1 text-sm leading-6 text-fg-2">{selectedReviewCandidate.episodeLabel} · {selectedReviewCandidate.processLabel} · {selectedReviewCandidate.subject.revisionId}</p>
              <p className="mt-3 text-xs text-fg-3">{hubText("아래 통합 작업대에서 고정 원고 의견, 수정, 승인과 빠른 출력을 이어가요.")}</p>
            </div> : <div className="rounded-2xl border border-warn/35 bg-warn/10 p-6" role="alert">
              <h3 className="font-semibold text-fg">{t("productionHub.manuscript.pinnedRevisionUnverifiable", "고정 검수 revision을 확인할 수 없어요")}</h3>
              <p className="mt-1 text-sm text-fg-2">{hubText("일반 작업 버전으로 자동 대체하지 않았어요. 버전 이력에서 검수 snapshot을 확인하세요.")}</p>
            </div>}
          </div>
        </div> : <div className="mt-5 rounded-2xl border border-dashed border-line p-8 text-center">
          <MessageSquare className="mx-auto size-7 text-fg-3" aria-hidden="true" />
          <p className="mt-2 font-semibold text-fg">{t("productionHub.manuscript.emptyReviews", "아직 검수본이 없어요")}</p>
          <p className="mt-1 text-sm text-fg-2">{hubText("Studio에서 저장된 원고를 고정 검수본으로 캡처하면 위치 피드백, 개인 초안, 댓글, 비교, 승인을 사용할 수 있어요.")}</p>
        </div>}
      </section>
      {!requestedReviewMissing ? <Suspense fallback={<ManuscriptFeatureFallback label={hubText("통합 제작 흐름")} />}>
        <ProductionUnifiedManuscriptFlow
          projectId={data.project.id}
          workId={data.project.workId}
          process={selectedProcess}
          candidate={selectedReviewCandidate}
          editorHref={editorHref}
          onOpen={openLifecycleDestination}
        />
      </Suspense> : null}
    </div> : null}

    {view === "delivery" ? <div
      id="manuscript-panel-delivery"
      role="tabpanel"
      aria-label={activeView.label}
      className="space-y-4"
    >
      <ProcessNavigator processes={processes} selected={selectedProcess} view="delivery" onSelect={selectProcess} />
      {selectedProcess ? <ProductionManuscriptLifecyclePanel process={selectedProcess} compact onOpen={openLifecycleDestination} /> : null}
      <Suspense fallback={<ManuscriptFeatureFallback label={hubText("빠른 출력")} />}>
        <ProductionQuickExportPanel
          projectId={data.project.id}
          workId={data.project.workId}
          candidate={selectedReviewCandidate}
          process={selectedProcess}
        />
      </Suspense>
      <ProductionManuscriptDeliveryHub
        projectId={data.project.workId}
        subject={selectedReviewSubject}
        process={selectedProcess}
        onOpenFeedback={() => setView("feedback")}
      />
    </div> : null}

    {view === "assistant" ? <div
      id="manuscript-panel-assistant"
      role="tabpanel"
      aria-label={activeView.label}
      className="space-y-4"
    >
      <ProcessNavigator processes={processes} selected={selectedProcess} view="assistant" onSelect={selectProcess} />
      <Suspense fallback={<ManuscriptFeatureFallback label={hubText("비파괴 AI 보조")} />}>
        <ProductionFocusedAiWorkflow
          workId={data.project.workId}
          process={selectedProcess}
          editorHref={editorHref}
        />
      </Suspense>
      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex items-start gap-3">
          <Compass className="mt-0.5 size-5 text-accent" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-fg">{hubText("원고 컨텍스트를 유지하는 AI 보조")}</h2>
            <p className="mt-1 text-sm leading-6 text-fg-2">
              {hubText("선택한 공정의 요청을 Studio 편집기로 넘겨요. 실행 전에 공급 방식, 외부 전송, 예상 비용을 확인하며 결과는 원본 대신 새 작업으로 적용해요.")}
            </p>
          </div>
        </div>
      </section>
      <StudioProjectAssistantPanel
        projectId={data.project.workId}
        section={selectedProcess?.processType === "text" ? "story" : "review"}
        locale="ko"
      />
    </div> : null}

    {view === "permissions" ? <div
      id="manuscript-panel-permissions"
      role="tabpanel"
      aria-label={activeView.label}
    >
      <Suspense fallback={<ManuscriptFeatureFallback label={hubText("초대 프리셋")} />}>
        <ProductionRolePresetPanel canManage={data.project.access.manageMembers} />
      </Suspense>
    </div> : null}

    {view === "start" ? <div
      id="manuscript-panel-start"
      role="tabpanel"
      aria-label={activeView.label}
    >
      <Suspense fallback={<ManuscriptFeatureFallback label={hubText("역할별 시작 가이드")} />}>
        <ProductionAdoptionCenter
          isDemo={isDemo}
          process={selectedProcess}
          candidate={selectedReviewCandidate}
          editorHref={selectedProcess ? editorHref : defaultEditorHref}
          externalReviewHref={selectedExternalReviewHref}
          onOpen={(destination) => setView(destination)}
        />
      </Suspense>
    </div> : null}

    {view === "activity" ? <div
      id="manuscript-panel-activity"
      role="tabpanel"
      aria-label={activeView.label}
    >
      <section className="rounded-3xl border border-line bg-card p-4 sm:p-6" aria-labelledby="manuscript-activity-title"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="manuscript-activity-title" className="text-xl font-semibold text-fg">{hubText("원고 활동")}</h2><p className="mt-1 text-sm text-fg-2">{hubText("버전 생성과 검수 상태 변경을 ProjectGraph 시간순으로 표시해요.")}</p></div><Badge className="border-line bg-panel text-fg-2"><Clock3 className="mr-1 size-3.5" aria-hidden="true" />{formatI18nTemplate(hubText("최근 {v0}건"), { v0: activities.length })}</Badge></div><ol className="mt-5 space-y-2">{activities.map((activity) => <li key={activity.id} className="grid gap-3 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]"><span className="flex size-10 items-center justify-center rounded-xl border border-line bg-card text-accent">{activity.kind === "revision" ? <History className="size-4" aria-hidden="true" /> : <MessageSquare className="size-4" aria-hidden="true" />}</span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-fg">{activity.title}</p><Badge className="border-line bg-card text-fg-3">{activity.artifactTitle}</Badge></div><p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-2">{activity.detail}</p></div><time className="text-xs text-fg-3" dateTime={activity.occurredAt}>{formatProductionShortDateTime(activity.occurredAt)}</time></li>)}{activities.length === 0 ? <li className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-fg-3">{t("productionHub.manuscript.emptyActivity", "표시할 활동이 없어요.")}</li> : null}</ol></section>
    </div> : null}
  </div>;
}
