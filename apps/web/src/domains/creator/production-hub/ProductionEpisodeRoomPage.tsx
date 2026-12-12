import "../studio-shell/creator-workflow-surfaces.css";
import {
  analyzeProductionChangeImpact,
  episodeScope,
  evaluateHandoffReadiness,
  type ClarificationThread,
  type ReviewDecision,
  type ReviewLane,
} from "@toonstudio/core/production";
import { ArrowLeft, Compass, Download, Layers3, Link2, ListPlus, PenLine } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";

import { ProductionClarificationAnswer } from "./ProductionClarificationAnswer";
import { ProductionCollabInboxSection } from "./ProductionCollabInboxSection";
import { ProductionEpisodeFileBoxDrawer } from "./ProductionEpisodeFileBoxDrawer";
import { ProductionEpisodeQcChecklist } from "./ProductionEpisodeQcChecklist";
import { ProductionEpisodeReviewRoom } from "./ProductionEpisodeReviewRoom";
import { ProductionProjectHeader } from "./ProductionProjectHeader";
import { ProductionSampleJourneyGuide } from "./ProductionSampleJourneyGuide";
import { ProductionVisualPlanningWorkspace } from "./ProductionVisualPlanningWorkspace";
import {
  getStudioProjectByWork,
  getStudioReviewPreviews,
  listStudioArtifactRevisions,
  listStudioReviews,
} from "../project-graph/studio-project-graph-client";
import type { ComparePoolItem } from "./compare-review-model";
import {
  buildCompareImageUrlMap,
  buildComparePreviewRequests,
  resolveCompareImageUrlFromMap,
  type ComparePreviewResultLike,
} from "./compare-review-image-url";
import {
  buildPreviousEpisodePoolItems,
  findPreviousEpisode,
} from "./compare-previous-episode-pages";
import type {
  StudioReviewSummary,
  StudioRevisionRecord,
} from "../project-graph/studio-project-graph-contract";
import {
  buildProductionManuscriptProcesses,
  type ProductionManuscriptProcess,
} from "./production-manuscript-model";
import { productionDemoAdapter } from "./production-demo-adapter";
import {
  buildProductionEpisodeRoomCsv,
  downloadEpisodeRoomCsv,
  parseHandoffGateParam,
  parseRedlineLayerParam,
  type HandoffGateId,
  type RedlineLayerId,
} from "./production-episode-room-csv";
import { resolveEpisodeActiveReviewRoundId } from "./production-episode-room-model";
import {
  clarificationCategoryLabel,
  clarificationStatusLabel,
  episodeStateLabel,
  episodeStateTone,
  instructionPriorityLabel,
  instructionPriorityTone,
  latitudeLabel,
  productionAssignmentName,
  productionProcessLabel,
} from "./production-labels";
import { createProductionTaskDraft } from "./production-workboard-model";
import { productionSurfacePath } from "./production-project-surfaces";
import { buildProductionReviewDeepLinkPath } from "./production-review-deep-link-model";
import { episodeListPath } from "./production-work-focus";
import { ProductionAvatar, ProductionEmptyState, ProductionPill, ProductionSectionCard } from "./production-ui";
import { usePreferredRoleLens } from "./use-preferred-role-lens";
import { useProductionProjectSession } from "./use-production-project-session";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { FlowProgress } from "@/shared/components/layout/FlowProgress";
import { LAYOUT_TOKENS } from "@/shared/components/layout/layout-tokens";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import { ProductionProjectSignIn } from "./ProductionProjectSignIn";
import { cn } from "@/shared/lib/utils";

const LazyTeamVotePanel = lazyRetry(
  () => import("./TeamVotePanel").then((m) => ({ default: m.TeamVotePanel })),
  "TeamVotePanel",
);

const REDLINE_LAYER_OPTIONS: ReadonlyArray<{
  readonly id: RedlineLayerId;
  readonly ko: string;
  readonly en: string;
  readonly slaKo: string;
  readonly slaEn: string;
}> = [
  { id: "anatomical-pose-fix", ko: "인체·동세 레드라인", en: "Anatomical Pose Redline", slaKo: "작화 리드 4h 이내 반영", slaEn: "Art lead turnaround <= 4h" },
  { id: "balloon-tail-lead", ko: "말풍선 꼬리·시선 유도", en: "Balloon Tail & Eye-Lead", slaKo: "식자·콘티 공동 2h 검증", slaEn: "Lettering + storyboard 2h check" },
  { id: "lighting-continuity", ko: "조명·색온도 연속성", en: "Lighting & Color Continuity", slaKo: "채색·후보정 LUT 동기화 3h", slaEn: "Color + post LUT sync <= 3h" },
];

const HANDOFF_GATE_OPTIONS: ReadonlyArray<{
  readonly id: HandoffGateId;
  readonly ko: string;
  readonly en: string;
  readonly slaKo: string;
  readonly slaEn: string;
}> = [
  { id: "zero-blocking-threads", ko: "블로커가 남으면 잠금", en: "Zero Blocking Threads Lock", slaKo: "블로커가 모두 풀릴 때까지 다음 공정으로 넘기지 않음", slaEn: "Hold downstream handoff until all blockers resolve" },
  { id: "pd-art-dual-signoff", ko: "PD·작화 이중 승인", en: "PD & Art Dual Sign-Off", slaKo: "PD와 작화 감독이 모두 승인하면 게시 대기열로 이동", slaEn: "Require PD + Art Director dual sign-off before publish queue" },
  { id: "emergency-hotfix-lane", ko: "긴급 핫픽스 패스트트랙", en: "Emergency Hotfix Fast-Track", slaKo: "마감 직전이면 30분 안에 조건부로 먼저 반영하고 나중에 감사", slaEn: "30m conditional fast-track with post-handoff audit log" },
];

function RoomState({ children, kind }: { readonly children: ReactNode; readonly kind: "pending" | "error" | "blocked" }) {
  return (
    <div
      data-route-pending={kind === "pending" ? "production-episode" : undefined}
      data-route-error={kind === "error" ? "production-episode" : undefined}
      data-route-blocked={kind === "blocked" ? "production-episode" : undefined}
      className="min-h-dvh bg-canvas p-6 text-fg"
    >
      <div className={cn("mx-auto max-w-3xl rounded-2xl border p-6", kind === "error" ? "border-bad/30 bg-bad/10" : "border-line bg-card", kind === "pending" && "opacity-80")}>
        {children}
      </div>
    </div>
  );
}

export function ProductionEpisodeRoomPage() {
  const params = useParams<{ projectId: string; episodeId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { state: listState } = useLocation();
  const actorId = useApp((state) => state.userId);
  const { ready: authReady } = useSession();
  const project = useProductionProjectSession(params.projectId, actorId, productionDemoAdapter, { authReady });
  const [roleLens, setRoleLens] = usePreferredRoleLens("art");
  const [planningOpen, setPlanningOpen] = useState(false);
  const [teamVoteOpen, setTeamVoteOpen] = useState(false);
  const [convertedThreadIds, setConvertedThreadIds] = useState<readonly string[]>([]);
  const [copiedRoomUrl, setCopiedRoomUrl] = useState(false);
  const [redlineLayer, setRedlineLayer] = useState<RedlineLayerId>(() =>
    parseRedlineLayerParam(searchParams.get("redline")),
  );
  const [handoffGate, setHandoffGate] = useState<HandoffGateId>(() =>
    parseHandoffGateParam(searchParams.get("gate")),
  );
  const bt = useBilingual("ProductionEpisodeRoomPage");
  const isKo = getCurrentUiLocale().startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const activeLayerOption = REDLINE_LAYER_OPTIONS.find((item) => item.id === redlineLayer) ?? REDLINE_LAYER_OPTIONS[0];
  const activeGateOption = HANDOFF_GATE_OPTIONS.find((item) => item.id === handoffGate) ?? HANDOFF_GATE_OPTIONS[0];

  const selectRedlineLayer = (nextLayer: RedlineLayerId) => {
    setRedlineLayer(nextLayer);
    setCopiedRoomUrl(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextLayer === "anatomical-pose-fix") next.delete("redline");
        else next.set("redline", nextLayer);
        return next;
      },
      { replace: true, state: listState },
    );
  };

  const selectHandoffGate = (nextGate: HandoffGateId) => {
    setHandoffGate(nextGate);
    setCopiedRoomUrl(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextGate === "zero-blocking-threads") next.delete("gate");
        else next.set("gate", nextGate);
        return next;
      },
      { replace: true, state: listState },
    );
  };

  const [compareProcesses, setCompareProcesses] = useState<readonly ProductionManuscriptProcess[]>([]);
  const [compareLoadState, setCompareLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [previousEpisodePages, setPreviousEpisodePages] = useState<readonly ComparePoolItem[]>([]);
  const [compareImageUrls, setCompareImageUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const compareLoadGeneration = useRef(0);
  const compareWorkId = project.aggregate?.workId ?? null;
  const compareEpisodeId = params.episodeId ?? null;
  const compareProjectId = project.aggregate?.projectId ?? null;
  const compareIsDemo = project.isDemo;
  const previousEpisode = useMemo(
    () => (project.aggregate && compareEpisodeId ? findPreviousEpisode(project.aggregate, compareEpisodeId) : null),
    [project.aggregate, compareEpisodeId],
  );
  const previousEpisodeId = previousEpisode?.episodeId ?? null;
  const previousEpisodeLabel = previousEpisode?.episodeLabel ?? "지난 회차";
  const resolveCompareImageUrl = useCallback(
    (processId: string, revisionId: string) => resolveCompareImageUrlFromMap(compareImageUrls)(processId, revisionId),
    [compareImageUrls],
  );

  useEffect(() => {
    if (compareIsDemo || !compareWorkId || !compareEpisodeId) return;
    const current = ++compareLoadGeneration.current;
    let cancelled = false;
    setCompareLoadState("loading");
    void (async () => {
      try {
        const studioProject = await getStudioProjectByWork(compareWorkId);
        const pairs: Array<{
          readonly artifactId: string;
          readonly revisions: readonly StudioRevisionRecord[];
          readonly reviews: readonly StudioReviewSummary[];
        }> = [];
        const requestBatchSize = 6;
        for (let offset = 0; offset < studioProject.artifacts.length; offset += requestBatchSize) {
          const batch = await Promise.all(studioProject.artifacts.slice(offset, offset + requestBatchSize).map(async (artifact) => {
            const [revisions, reviews] = await Promise.all([
              listStudioArtifactRevisions(artifact.id),
              listStudioReviews(artifact.id),
            ]);
            return { artifactId: artifact.id, revisions, reviews } as const;
          }));
          pairs.push(...batch);
        }
        if (cancelled || current !== compareLoadGeneration.current) return;
        const all = buildProductionManuscriptProcesses({
          project: studioProject,
          revisionsByArtifact: Object.fromEntries(pairs.map((entry) => [entry.artifactId, entry.revisions])),
          reviewsByArtifact: Object.fromEntries(pairs.map((entry) => [entry.artifactId, entry.reviews])),
          episodeId: null,
        });
        const currentProcesses = all.filter((process) => process.artifact.scope.episodeId === compareEpisodeId);
        const previousProcesses = previousEpisodeId
          ? all.filter((process) => process.artifact.scope.episodeId === previousEpisodeId)
          : [];
        const previewRequests = buildComparePreviewRequests(
          [...currentProcesses, ...previousProcesses],
          { projectId: studioProject.id, workId: compareWorkId },
        );
        const previewResults: ComparePreviewResultLike[] = [];
        const previewBatchSize = 4;
        for (let offset = 0; offset < previewRequests.length; offset += previewBatchSize) {
          const batch = await Promise.all(previewRequests.slice(offset, offset + previewBatchSize).map(async (request) => {
            try {
              const result = await getStudioReviewPreviews(request.reviewId, request);
              return result.ok
                ? { artifactId: request.artifactId, revisionId: request.revisionId, previews: result.previews }
                : null;
            } catch {
              return null;
            }
          }));
          for (const entry of batch) if (entry) previewResults.push(entry);
        }
        if (cancelled || current !== compareLoadGeneration.current) return;
        const imageUrlMap = buildCompareImageUrlMap(previewResults);
        const resolveImageUrl = resolveCompareImageUrlFromMap(imageUrlMap);
        setCompareImageUrls(imageUrlMap);
        setCompareProcesses(currentProcesses);
        setPreviousEpisodePages(previousEpisodeId && compareProjectId
          ? buildPreviousEpisodePoolItems({
            processes: previousProcesses,
            projectId: compareProjectId,
            episodeId: previousEpisodeId,
            episodeLabel: previousEpisodeLabel,
            resolveImageUrl,
            addedBy: actorId ?? "me",
            addedAt: new Date().toISOString(),
          })
          : []);
        setCompareLoadState("ready");
      } catch {
        if (cancelled || current !== compareLoadGeneration.current) return;
        setCompareLoadState("error");
      }
    })();
    return () => { cancelled = true; };
  }, [compareWorkId, compareEpisodeId, compareIsDemo, previousEpisodeId, previousEpisodeLabel, compareProjectId, actorId]);

  if (!params.projectId || !params.episodeId) return <Navigate to="/production" replace />;
  if (project.loading) return <RoomState kind="pending">{bt("회차 룸을 불러오는 중…", "Loading the episode room…")}</RoomState>;
  if (project.requiresSignIn) return <ProductionProjectSignIn />;
  if (!project.aggregate || project.error) {
    return (
      <RoomState kind="error">
        <h1 className="font-bold">{bt("회차 룸을 열 수 없어요", "Can't open the episode room")}</h1>
        <p className="mt-2 text-sm text-fg-2">{project.error ?? bt("회차 데이터가 없어요.", "No episode data.")}</p>
        <Link className={buttonClass({ variant: "outline", className: "mt-4 min-h-11" })} to="/production">{bt("제작 관리 홈", "Production home")}</Link>
      </RoomState>
    );
  }

  const aggregate = project.aggregate;
  const episode = aggregate.episodes.find((entry) => entry.episodeId === params.episodeId);
  if (!episode) {
    return (
      <RoomState kind="blocked">
        <h1 className="font-bold">{bt("회차를 찾을 수 없어요", "Episode not found")}</h1>
        <p className="mt-2 text-sm text-fg-2">{bt("삭제됐거나 주소가 바뀌었을 수 있어요.", "It may have been removed or the link changed.")}</p>
        <Link className={buttonClass({ variant: "outline", className: "mt-4 min-h-11" })} to={productionSurfacePath(aggregate.projectId, "episodes")}>{bt("회차 목록", "Episode list")}</Link>
      </RoomState>
    );
  }

  const plan = [...aggregate.episodePlans]
    .filter((entry) => entry.episodeId === episode.episodeId)
    .sort((left, right) => right.revision - left.revision)[0] ?? null;
  const episodeTitle = plan
    ? bt(`${plan.episodeNumber}화 · ${plan.title}`, `Ep. ${plan.episodeNumber} · ${plan.title}`)
    : episode.episodeId;
  const handoff = aggregate.handoffs.find((entry) => entry.episodeId === episode.episodeId && !["superseded", "cancelled"].includes(entry.status));
  const clarifications = handoff ? aggregate.clarifications.filter((entry) => entry.handoffId === handoff.id) : [];
  const readiness = handoff ? evaluateHandoffReadiness({ package: handoff, clarifications }) : null;
  const viewerAssignment = aggregate.assignments.find((assignment) =>
    aggregate.parties.find((party) => party.id === assignment.partyId)?.accountUserId === actorId);
  const openChanges = aggregate.changeRequests.filter((request) =>
    request.episodeId === episode.episodeId && !["completed", "cancelled", "rejected"].includes(request.status));

  const handleCopyEpisodeRoomUrl = async () => {
    const query = searchParams.toString();
    const path = `/production/projects/${encodeURIComponent(aggregate.projectId)}/episodes/${encodeURIComponent(episode.episodeId)}`;
    const ok = await copyText(`${window.location.origin}${path}${query ? `?${query}` : ""}`);
    setCopiedRoomUrl(ok);
  };

  const handleExportEpisodeCsv = () => {
    const csv = buildProductionEpisodeRoomCsv({
      projectTitle: aggregate.title,
      episodeTitle,
      episodeState: episodeStateLabel(episode.state, bt),
      readinessScore: readiness ? readiness.score : null,
      redlineLayer,
      handoffGate,
      clarifications,
      openChanges,
    });
    downloadEpisodeRoomCsv("toonstudio-episode-room-report.csv", csv);
  };

  const flowSteps = [
    { label: bt("스토리 확정", "Story locked"), done: episode.storyLockApproved, active: episode.state.startsWith("story"), href: productionSurfacePath(aggregate.projectId, "planning") },
    { label: bt("인계", "Handoff"), done: Boolean(episode.activeHandoffId), active: episode.state === "art-clarification", href: productionSurfacePath(aggregate.projectId, "handoff") },
    { label: bt("콘티", "Storyboard"), done: episode.thumbnailLockApproved, active: episode.state.includes("thumbnail"), href: productionSurfacePath(aggregate.projectId, "production", `boardEpisode=${encodeURIComponent(episode.episodeId)}`) },
    { label: bt("최종 원고", "Final art"), done: Boolean(episode.visualRevisionRef) && episode.thumbnailLockApproved, active: episode.state === "final-art-production", href: productionSurfacePath(aggregate.projectId, "manuscripts", `episode=${encodeURIComponent(episode.episodeId)}`) },
    { label: bt("최종 검수", "Final proof"), done: episode.jointProofApproved, active: episode.state === "joint-proof", href: buildProductionReviewDeepLinkPath({ projectId: aggregate.projectId, episodeId: episode.episodeId }) },
    { label: bt("공개 준비", "Ready"), done: episode.state === "published", active: episode.state === "publish-ready", href: "/studio/publish" },
  ];
  const flowProgressSteps = flowSteps.map((step) => ({
    label: step.label,
    state: step.done ? ("done" as const) : step.active ? ("active" as const) : ("todo" as const),
    href: step.href,
  }));
  const nextFlowStep = flowSteps.find((step) => !step.done) ?? null;

  const canAnswer = (thread: ClarificationThread) => project.access.edit && (project.isDemo
    ? roleLens === "story"
    : viewerAssignment?.id === thread.answerOwnerAssignmentId);

  const approveLane = async (lane: ReviewLane, assignmentId: string) => {
    const policy = aggregate.reviewPolicies.find((entry) => entry.scope.id === episode.episodeId);
    if (!policy) return;
    const decision: ReviewDecision = {
      id: `decision-${globalThis.crypto.randomUUID()}`,
      reviewRoundId: resolveEpisodeActiveReviewRoundId(aggregate, episode.episodeId),
      lane,
      assignmentId,
      value: "approve",
      reasonCode: null,
      evidenceScopeRefs: [policy.scope],
      conditions: [],
      createdAt: new Date().toISOString(),
    };
    await project.execute({ type: "record-review-decision", policyId: policy.id, decision }, bt("승인을 기록했어요.", "Approval recorded."));
  };

  const convertClarificationToTask = async (thread: ClarificationThread) => {
    if (!project.access.edit || convertedThreadIds.includes(thread.id)) return;
    const base = createProductionTaskDraft(aggregate, `clarification-task-${globalThis.crypto.randomUUID()}`);
    const draft = {
      ...base,
      scope: episodeScope(aggregate.projectId, episode.episodeId),
      title: `[피드백→작업] ${thread.question.trim().slice(0, 80)}`,
      priority: thread.blocking ? ("urgent" as const) : ("normal" as const),
      status: "ready" as const,
      assignmentIds: thread.answerOwnerAssignmentId ? [thread.answerOwnerAssignmentId] : [],
    };
    await project.execute(
      { type: "upsert-task-batch", tasks: [draft], expectedAbsentTaskIds: [draft.id] },
      bt("피드백을 제작 보드 작업 카드로 등록했어요.", "Created a board task from this feedback."),
    );
    setConvertedThreadIds((prev) => (prev.includes(thread.id) ? prev : [...prev, thread.id]));
  };

  return (
    <div data-creator-workflow="production-episode" data-route-ready="production-episode" className="min-h-dvh bg-canvas text-fg">
      <ProductionProjectHeader aggregate={aggregate} access={project.access} roleLens={roleLens} onRoleLensChange={setRoleLens} saveState={project.saveState} isDemo={project.isDemo} />
      <div className="border-b border-line bg-card px-4 py-4 sm:px-6">
        <div className={cn("mx-auto min-w-0 max-w-full", LAYOUT_TOKENS.width.app)}>
          {project.isDemo ? <ProductionSampleJourneyGuide location="episode-room" /> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <Link
                className="inline-flex min-h-11 min-w-11 items-center gap-1 text-xs font-semibold text-fg-3 hover:text-accent"
                to={episodeListPath(aggregate.projectId, episode.episodeId, listState, episode.state === "published" || episode.state === "cancelled")}
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                {bt("회차 목록", "Episodes")}
              </Link>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{bt("회차 룸", "Episode room")}</p>
              <h1 className="mt-0.5 truncate text-2xl font-semibold tracking-tight text-fg">{episodeTitle}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ProductionPill tone={episodeStateTone(episode.state)}>{episodeStateLabel(episode.state, bt)}</ProductionPill>
              {readiness ? (
                <ProductionPill tone={readiness.ready ? "success" : "danger"}>
                  {bt(`인계 준비도 ${readiness.score}`, `Handoff readiness ${readiness.score}`)}
                </ProductionPill>
              ) : null}
              <button
                type="button"
                onClick={() => void handleCopyEpisodeRoomUrl()}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
              >
                <Link2 className="size-4" aria-hidden="true" />
                {copiedRoomUrl ? bt("회차 룸 링크 복사됨", "Copied link") : bt("회차 룸 링크 복사", "Copy episode link")}
              </button>
              <button
                type="button"
                onClick={handleExportEpisodeCsv}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
              >
                <Download className="size-4" aria-hidden="true" />
                {bt("회차 점검·질문 CSV", "Export episode CSV")}
              </button>
              <Link className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })} to={productionSurfacePath(aggregate.projectId, "manuscripts", `episode=${encodeURIComponent(episode.episodeId)}`)}>
                <Layers3 className="size-4" aria-hidden="true" />
                {bt("원고·버전", "Manuscripts")}
              </Link>
            </div>
          </div>
          <div className="mt-4 max-w-full overflow-x-auto snap-x snap-mandatory">
            <FlowProgress
              ariaLabel={bt("회차 진행 단계", "Episode stages")}
              steps={flowProgressSteps}
              nextAction={nextFlowStep ? { label: nextFlowStep.label, href: nextFlowStep.href } : null}
              nextPrefix={bt("다음 행동", "Next step")}
              allDoneLabel={bt("모든 단계를 마쳤어요", "All stages are complete")}
              className="min-w-0 max-w-full [&_ol]:max-w-full [&_ol]:snap-x [&_ol]:snap-mandatory [&_ol>li]:shrink-0 [&_ol>li]:snap-start"
            />
          </div>
        </div>
      </div>

      <div className={cn("mx-auto space-y-4 p-4 sm:p-6", LAYOUT_TOKENS.width.app)}>
        {project.notice ? (
          <div className={cn("rounded-xl border px-3 py-2 text-xs", project.saveState === "error" ? "border-bad/30 bg-bad/10 text-fg" : "border-good/30 bg-good/10 text-fg")} role="status">
            {project.notice}
          </div>
        ) : null}

        <section
          data-testid="episode-room-rea-redline-bar"
          aria-label={pickLang("레드라인과 인계 기준 미리보기", "Redline and handoff criteria preview")}
          className="mt-4 rounded-2xl border border-line bg-card p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-accent">
                SyncSketch · Frame.io · ShotGrid Review · Kitsu
              </p>
              <h2 className="mt-1 text-sm font-bold text-fg">
                {pickLang("레드라인과 인계 기준 미리보기", "Redline and handoff criteria preview")}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-fg-2">
                {pickLang(
                  "아래 선택은 예시만 바꿔요. 실제 원고나 검수·인계 승인 기준은 바뀌지 않아요.",
                  "These choices change the example only. They do not change the manuscript, review rules, or handoff approval criteria.",
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {REDLINE_LAYER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`episode-room-rea-layer-${opt.id}`}
                  aria-pressed={redlineLayer === opt.id}
                  onClick={() => selectRedlineLayer(opt.id)}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold transition-colors [word-break:keep-all] ${
                    redlineLayer === opt.id
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {pickLang(opt.ko, opt.en)}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("인계 기준 예시", "Example handoff criteria")}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {HANDOFF_GATE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`episode-room-rea-gate-${opt.id}`}
                  aria-pressed={handoffGate === opt.id}
                  onClick={() => selectHandoffGate(opt.id)}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold transition-colors [word-break:keep-all] ${
                    handoffGate === opt.id
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-line bg-panel text-fg-2"
                  }`}
                >
                  {pickLang(opt.ko, opt.en)}
                </button>
              ))}
            </div>
          </div>
          <p
            data-testid="episode-room-rea-status"
            aria-live="polite"
            className="mt-2 rounded-xl border border-line bg-panel p-2.5 font-mono text-xs text-fg-2"
          >
            {pickLang(
              `레이어 예시: ${activeLayerOption.ko} (${activeLayerOption.slaKo}) · 인계 기준 예시: ${activeGateOption.ko} · 예상 영향: ${activeGateOption.slaKo}`,
              `Example layer: ${activeLayerOption.en} (${activeLayerOption.slaEn}) · Example handoff criteria: ${activeGateOption.en} · Expected effect: ${activeGateOption.slaEn}`,
            )}
          </p>
        </section>

        <ProductionEpisodeReviewRoom
          aggregate={aggregate}
          episodeId={episode.episodeId}
          isDemo={project.isDemo}
          canEdit={project.access.edit}
          roleLens={roleLens}
          viewerAssignmentId={viewerAssignment?.id ?? null}
          onApproveLane={approveLane}
          compareProcesses={compareProcesses}
          resolveCompareImageUrl={resolveCompareImageUrl}
          previousEpisodePages={previousEpisodePages}
          compareLoadState={compareLoadState}
        />

        <ProductionEpisodeQcChecklist aggregate={aggregate} episodeId={episode.episodeId} />

        <section className="rounded-2xl border border-line bg-card p-4" aria-label={bt("이 회차의 협업 알림", "Collaboration alerts for this episode")}>
          <ProductionCollabInboxSection aggregate={aggregate} actorId={actorId} episodeId={episode.episodeId} />
        </section>

        <div className="grid gap-4 xl:grid-cols-3">
          <ProductionSectionCard
            title={bt("질문·결정", "Questions & decisions")}
            description={bt("장면과 컷에 붙은 협업 질문이에요. 진행을 막는 질문은 답이 기록될 때까지 다음 공정을 잠가요.", "Questions pinned to scenes and cuts. Blocking questions lock the next step until answered.")}
          >
            {clarifications.length ? (
              <ul className="space-y-2">
                {clarifications.map((thread) => {
                  const blockingOpen = thread.blocking && thread.status === "open";
                  const asker = productionAssignmentName(aggregate, thread.askedByAssignmentId);
                  const owner = productionAssignmentName(aggregate, thread.answerOwnerAssignmentId);
                  return (
                    <li key={thread.id} className={cn("rounded-xl border p-3", blockingOpen ? "border-bad/35 bg-bad/10" : "border-line bg-panel")}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ProductionPill tone={blockingOpen ? "danger" : "neutral"}>
                          {blockingOpen ? bt("진행 막힘", "Blocking") : clarificationCategoryLabel(thread.category, bt)}
                        </ProductionPill>
                        <ProductionPill tone={thread.status === "decision-recorded" ? "success" : "warning"}>{clarificationStatusLabel(thread.status, bt)}</ProductionPill>
                      </div>
                      <p className="mt-2 text-xs font-semibold leading-5 text-fg">{thread.question}</p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-fg-3">
                        <ProductionAvatar name={asker} size="sm" />
                        {asker} → {owner}
                      </p>
                      {thread.answer ? <p className="mt-2 rounded-lg bg-raised p-2 text-xs leading-5 text-fg-2">{thread.answer}</p> : null}
                      {blockingOpen ? (
                        <ProductionClarificationAnswer
                          thread={thread}
                          canAnswer={canAnswer(thread)}
                          isDemo={project.isDemo}
                          execute={project.execute}
                          lockedHint={project.isDemo
                            ? bt(`${owner}님(답변 담당)만 기록할 수 있어요. 위 "내 역할"을 스토리 작가로 바꿔 보세요.`, `Only ${owner} (answer owner) can record it. Switch "My role" above to Story writer.`)
                            : bt(`${owner}님(답변 담당)만 기록할 수 있어요.`, `Only ${owner} (answer owner) can record it.`)}
                        />
                      ) : null}
                      {project.access.edit ? (
                        <div className="mt-2 flex items-center justify-end">
                          <button
                            type="button"
                            data-testid={`convert-clarification-task-${thread.id}`}
                            disabled={convertedThreadIds.includes(thread.id)}
                            onClick={() => void convertClarificationToTask(thread)}
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:border-accent hover:text-accent disabled:opacity-50"
                          >
                            <ListPlus className="size-3.5" aria-hidden="true" />
                            {convertedThreadIds.includes(thread.id)
                              ? bt("보드 카드로 등록됨", "Added to board")
                              : bt("업무 카드로 전환", "Convert to task")}
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <ProductionEmptyState title={bt("열린 질문이 없어요", "No open questions")} description={bt("인계 화면에서 질문을 남기면 여기에 모여요.", "Questions from the handoff show up here.")} />
            )}
          </ProductionSectionCard>

          <ProductionSectionCard
            title={bt("스토리 의도", "Story intent")}
            description={plan ? bt(`회차 기획 ${plan.revision}번째 버전 기준`, `From episode plan version ${plan.revision}`) : bt("회차 기획이 아직 없어요", "No episode plan yet")}
          >
            {plan ? (
              <div className="space-y-2">
                <div className="rounded-xl border border-accent/30 bg-accent-soft p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-accent">{bt("한 줄 요약", "Logline")}</p>
                  <p className="mt-1.5 text-sm font-semibold leading-6 text-fg">{plan.logline}</p>
                </div>
                <dl className="space-y-2 text-xs">
                  {[
                    [bt("오프닝", "Opening"), plan.openingHook],
                    [bt("핵심 갈등", "Core conflict"), plan.coreConflict],
                    [bt("전환점", "Turning points"), plan.turningPoints.join(", ")],
                    [bt("클리프행어", "Cliffhanger"), plan.cliffhanger],
                  ].filter(([, value]) => Boolean(value)).map(([label, value]) => (
                    <div key={label} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 rounded-lg bg-panel p-2.5">
                      <dt className="text-fg-3">{label}</dt>
                      <dd className="text-fg">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : (
              <ProductionEmptyState title={bt("회차 기획이 없어요", "No episode plan")} description={bt("기획 화면에서 한 줄 요약과 클리프행어를 정하면 여기에 보여요.", "Set a logline and cliffhanger in Planning.")} />
            )}
          </ProductionSectionCard>

          <div className="space-y-4">
            <ProductionSectionCard
              title={bt("변경 영향", "Change impact")}
              description={bt("확정한 뒤에 생긴 변경이 다음 공정, 일정, 계약에 주는 영향이에요.", "How changes after a lock affect later steps, schedule and contracts.")}
            >
              {openChanges.length ? (
                <ul className="space-y-2">
                  {openChanges.map((request) => {
                    const impact = analyzeProductionChangeImpact({ request });
                    return (
                      <li key={request.id} className="rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs">
                        <p className="font-semibold leading-5 text-fg">{request.reason}</p>
                        {impact.explanation[0] ? <p className="mt-1 leading-5 text-fg-2">{impact.explanation[0]}</p> : null}
                        {impact.affectedProcessKeys.length ? (
                          <p className="mt-1 text-fg-2">
                            {bt("영향 공정", "Affected")}: {impact.affectedProcessKeys.map((key) => productionProcessLabel(aggregate, key, bt)).join(" · ")}
                          </p>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {impact.requiresScheduleRebaseline ? <ProductionPill tone="warning">{bt("일정 조정 필요", "Reschedule needed")}</ProductionPill> : null}
                          {impact.requiresCompensationReview ? <ProductionPill tone="warning">{bt("보상 검토", "Pay review")}</ProductionPill> : null}
                          {impact.requiresAgreementChange ? <ProductionPill tone="danger">{bt("계약 변경", "Contract change")}</ProductionPill> : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-fg-3">{bt("열린 변경 요청이 없어요.", "No open change requests.")}</p>
              )}
            </ProductionSectionCard>

            <ProductionSectionCard
              title={bt("꼭 지킬 것·자유로운 것", "Keep vs. free to change")}
              description={bt("스토리 의도와 그림 작가가 고를 수 있는 범위를 함께 봐요.", "Story intent alongside the artist's creative room.")}
            >
              {handoff?.instructions.length ? (
                <ul className="space-y-2">
                  {handoff.instructions.map((instruction) => (
                    <li key={instruction.id} className="rounded-xl border border-line bg-panel p-3">
                      <div className="flex flex-wrap gap-1.5">
                        <ProductionPill tone={instructionPriorityTone(instruction.priority)}>{instructionPriorityLabel(instruction.priority, bt)}</ProductionPill>
                        <ProductionPill>{latitudeLabel(instruction.latitude, bt)}</ProductionPill>
                      </div>
                      <p className="mt-2 text-xs leading-5 text-fg">{instruction.text}</p>
                      <p className="mt-1 text-xs text-fg-3">{instruction.rationale}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-fg-3">{bt("넘길 작업 지시가 없어요.", "No handoff instructions.")}</p>
              )}
            </ProductionSectionCard>
          </div>
        </div>

        <ProductionEpisodeFileBoxDrawer
          aggregate={aggregate}
          episodeId={episode.episodeId}
          compareProcesses={compareProcesses}
          bt={bt}
        />

        <details
          data-testid="episode-room-team-vote-disclosure"
          className="rounded-2xl border border-line bg-card"
          onToggle={(event) => {
            if (event.currentTarget.open) setTeamVoteOpen(true);
          }}
        >
          <summary
            onClick={() => setTeamVoteOpen(true)}
            className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-2 text-sm font-bold text-fg outline-none transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
          >
            <span>{bt("팀 시안 투표 · 결정 기록", "Team option vote · Decision log")}</span>
            <span className="text-xs font-normal text-fg-3">{bt("표지·콘티 시안 집계", "Poll & decision log")}</span>
          </summary>
          {teamVoteOpen ? (
            <div className="border-t border-line p-4">
              <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("팀 투표 패널을 여는 중…", "Opening team vote panel…")}</p>}>
                <LazyTeamVotePanel
                  projectId={aggregate.projectId}
                  episodeId={episode.episodeId}
                  currentUserId={actorId ?? (project.isDemo ? "demo-viewer" : null)}
                  canEdit={project.access.edit}
                />
              </Suspense>
            </div>
          ) : null}
        </details>

        <details
          className="group rounded-2xl border border-line bg-card"
          onToggle={(event) => setPlanningOpen(event.currentTarget.open)}
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2">
              <Compass className="size-4 text-accent" aria-hidden="true" />
              {bt("컷 설계 작업대 (장면, 컷, 세로 독자 보기)", "Cut planning — scenes, cuts and scroll view")}
            </span>
            <span className="flex items-center gap-2 text-xs font-normal text-fg-3">
              {productionAssignmentName(aggregate, aggregate.assignments.find((entry) => entry.roleType === "art-lead")?.id ?? "")}
              <PenLine className="size-4" aria-hidden="true" />
            </span>
          </summary>
          {planningOpen ? (
            <div className="border-t border-line p-4">
              <ProductionVisualPlanningWorkspace
                aggregate={aggregate}
                execute={project.execute}
                canEdit={project.access.edit}
                initialEpisodeId={episode.episodeId}
                showEpisodeRail={false}
                compact
                defaultView="scroll"
              />
            </div>
          ) : null}
        </details>
      </div>
    </div>
  );
}
