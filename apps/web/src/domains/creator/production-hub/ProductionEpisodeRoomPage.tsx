import "../studio-shell/creator-workflow-surfaces.css";
import {
  analyzeProductionChangeImpact,
  episodeScope,
  evaluateHandoffReadiness,
  type ClarificationThread,
  type ReviewDecision,
  type ReviewLane,
} from "@toonstudio/contracts/production";
import { ArrowLeft, Bell, BookOpenText, Compass, Download, GitCompareArrows, Layers3, Link2, ListChecks, ListPlus, MessageCircleQuestion, Milestone, Vote } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";

import { activeClarificationAssignmentIds } from "./production-clarification-actor";
import { ProductionClarificationAnswer } from "./ProductionClarificationAnswer";
import { ProductionCollabInboxSection } from "./ProductionCollabInboxSection";
import { ProductionEpisodeFileBoxDrawer } from "./ProductionEpisodeFileBoxDrawer";
import { ProductionEpisodeQcChecklist } from "./ProductionEpisodeQcChecklist";
import { EpisodeCorrectionExample } from "./EpisodeCorrectionExample";
import { EpisodeCutStrip } from "./EpisodeCutStrip";
import { currentEpisodeHandoff } from "./handoff-next-process-model";
import { episodeQuestionAnchor, focusEpisodeQuestion } from "./episode-cut-strip-model";
import { ProductionEpisodeReviewRoom } from "./ProductionEpisodeReviewRoom";
import { ProductionFold } from "./ProductionFold";
import { ProductionProjectHeader, type ProductionHeaderTool } from "./ProductionProjectHeader";
import { ProductionSceneFigure } from "./ProductionSceneFigure";
import { ProductionSampleJourneyGuide } from "./ProductionSampleJourneyGuide";
import { SampleEpisodeBrief } from "./SampleEpisodeBrief";
import { sampleLessonForEpisode } from "./sample-episode-lesson";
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
import { deriveEpisodeStageStates } from "./production-episode-stage";
import { listStageGates } from "./production-api";
import { stageGatePublishSummary } from "./stage-gate-sync";
import type { StageGateStageId } from "./stage-consensus-gate-model";
import { buildProductionReviewDeepLinkPath } from "./production-review-deep-link-model";
import { episodeListPath } from "./production-work-focus";
import { ProductionAvatar, ProductionEmptyState, ProductionPill } from "./production-ui";
import { usePreferredRoleLens } from "./use-preferred-role-lens";
import { useProductionProjectSession } from "./use-production-project-session";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { FlowProgress } from "@/shared/components/layout/FlowProgress";
import { LAYOUT_TOKENS } from "@/shared/components/layout/layout-tokens";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import { ProductionProjectSignIn } from "./ProductionProjectSignIn";
import { cn } from "@/shared/lib/utils";

const LazyStageGatePanel = lazyRetry(
  () => import("./StageGatePanel").then((m) => ({ default: m.StageGatePanel })),
  "StageGatePanel",
);
const LazyTeamVotePanel = lazyRetry(
  () => import("./TeamVotePanel").then((m) => ({ default: m.TeamVotePanel })),
  "TeamVotePanel",
);

function RoomState({ children, kind }: { readonly children: ReactNode; readonly kind: "pending" | "error" | "blocked" }) {
  return (
    <div
      data-route-pending={kind === "pending" ? "production-episode" : undefined}
      data-route-error={kind === "error" ? "production-episode" : undefined}
      data-route-blocked={kind === "blocked" ? "production-episode" : undefined}
      className="min-h-dvh bg-canvas p-6 text-fg"
    >
      <div className={cn("mx-auto max-w-3xl rounded-2xl border p-6 [word-break:keep-all]", kind === "error" ? "border-bad/30 bg-bad/10" : "border-line bg-card", kind === "pending" && "opacity-80")}>
        {children}
      </div>
    </div>
  );
}

export function ProductionEpisodeRoomPage() {
  const params = useParams<{ projectId: string; episodeId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { state: listState, hash, key: locationKey } = useLocation();
  const actorId = useApp((state) => state.userId);
  const { ready: authReady } = useSession();
  const project = useProductionProjectSession(params.projectId, actorId, productionDemoAdapter, { authReady });
  const [roleLens, setRoleLens] = usePreferredRoleLens("art");
  const [noteJump, setNoteJump] = useState<{ readonly threadId: string; readonly count: number } | null>(null);
  useEffect(() => {
    if (noteJump) focusEpisodeQuestion(noteJump.threadId);
  }, [noteJump]);
  const [convertedThreadIds, setConvertedThreadIds] = useState<readonly string[]>([]);
  const [copiedRoomUrl, setCopiedRoomUrl] = useState<"idle" | "copied" | "failed">("idle");
  const [redlineLayer, setRedlineLayer] = useState<RedlineLayerId>(() =>
    parseRedlineLayerParam(searchParams.get("redline")),
  );
  const [handoffGate, setHandoffGate] = useState<HandoffGateId>(() =>
    parseHandoffGateParam(searchParams.get("gate")),
  );
  const bt = useBilingual("ProductionEpisodeRoomPage");

  const selectRedlineLayer = (nextLayer: RedlineLayerId) => {
    setRedlineLayer(nextLayer);
    setCopiedRoomUrl("idle");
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
    setCopiedRoomUrl("idle");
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
  // 단계 합의 게이트 요약은 QC 게시 판정에도 닿아야 한다. 패널이 접혀
  // 있어도 판정이 게이트를 놓치지 않게 룸이 한 번 읽어 소유한다.
  // 읽기 실패는 null로 두고 QC가 통과로 치지 않는다.
  const [stageGateSummary, setStageGateSummary] = useState<{
    readonly publishBlockedBy: readonly StageGateStageId[];
  } | null>(null);
  useEffect(() => {
    if (compareIsDemo || !compareProjectId || !compareEpisodeId) {
      setStageGateSummary(null);
      return;
    }
    let cancelled = false;
    void listStageGates(compareProjectId, compareEpisodeId)
      .then((bundle) => {
        if (!cancelled) setStageGateSummary(stageGatePublishSummary(bundle));
      })
      .catch(() => {
        if (!cancelled) setStageGateSummary(null);
      });
    return () => { cancelled = true; };
  }, [compareEpisodeId, compareIsDemo, compareProjectId]);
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
        <Link className={buttonClass({ variant: "outline", className: "mt-4 min-h-11" })} to="/production">{bt("연재 관리", "Manage series")}</Link>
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
  const sampleLesson = sampleLessonForEpisode(project.isDemo, aggregate.projectId, episode.episodeId);
  const episodeNumber = /^episode-([1-9]\d{0,4})$/u.exec(episode.episodeId)?.[1];
  const episodeTitle = plan
    ? formatI18nTemplate(bt("{v0}화 · {v1}", "Ep. {v0} · {v1}"), { v0: plan.episodeNumber, v1: plan.title })
    : episodeNumber ? formatI18nTemplate(bt("{v0}화", "Ep. {v0}"), { v0: episodeNumber }) : episode.episodeId;
  const handoff = currentEpisodeHandoff(aggregate, episode);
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
    setCopiedRoomUrl(ok ? "copied" : "failed");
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

  // 완료 판정은 개요 레일·내비와 같은 단계 도출을 쓴다. 플래그만 보면
  // 공개된 회차인데 승인 플래그가 비어 있을 때 "다음 작업: 스토리 확정"처럼
  // 이미 지난 단계로 되돌려 보낸다.
  const stageDone = new Map(
    deriveEpisodeStageStates(episode).map((stage) => [stage.id, stage.status === "done"] as const),
  );
  const flowSteps = [
    { label: bt("스토리 확정", "Story locked"), done: stageDone.get("plan") ?? episode.storyLockApproved, active: episode.state.startsWith("story"), href: productionSurfacePath(aggregate.projectId, "planning") },
    { label: bt("인계", "Handoff"), done: Boolean(episode.activeHandoffId) || episode.state === "published", active: episode.state === "art-clarification", href: productionSurfacePath(aggregate.projectId, "handoff") },
    { label: bt("콘티", "Storyboard"), done: stageDone.get("storyboard") ?? episode.thumbnailLockApproved, active: episode.state.includes("thumbnail"), href: productionSurfacePath(aggregate.projectId, "production", `boardEpisode=${encodeURIComponent(episode.episodeId)}`) },
    { label: bt("최종 원고", "Final art"), done: stageDone.get("art") ?? (Boolean(episode.visualRevisionRef) && episode.thumbnailLockApproved), active: episode.state === "final-art-production", href: productionSurfacePath(aggregate.projectId, "manuscripts", `episode=${encodeURIComponent(episode.episodeId)}`) },
    { label: bt("최종 검수", "Final proof"), done: stageDone.get("review") ?? episode.jointProofApproved, active: episode.state === "joint-proof", href: buildProductionReviewDeepLinkPath({ projectId: aggregate.projectId, episodeId: episode.episodeId }) },
    { label: bt("공개 준비", "Ready"), done: episode.state === "published", active: episode.state === "publish-ready", href: "#production-episode-qc" },
  ];
  const flowProgressSteps = flowSteps.map((step) => ({
    label: step.label,
    state: step.done ? ("done" as const) : step.active ? ("active" as const) : ("todo" as const),
    href: step.href,
  }));
  // 취소된 회차에는 다음 작업을 제시하지 않는다.
  const nextFlowStep = episode.state === "cancelled"
    ? null
    : flowSteps.find((step) => !step.done) ?? null;

  const clarificationAssignmentIds = activeClarificationAssignmentIds(aggregate, actorId);
  const canAnswer = (thread: ClarificationThread) => project.access.edit && (project.isDemo
    ? roleLens === "story"
    : clarificationAssignmentIds.has(thread.answerOwnerAssignmentId));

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

  const tools: readonly ProductionHeaderTool[] = [
    { id: "manuscripts", label: bt("원고·버전", "Manuscripts"), icon: Layers3, to: productionSurfacePath(aggregate.projectId, "manuscripts", `episode=${encodeURIComponent(episode.episodeId)}`) },
    { id: "copy-link", label: bt("회차 룸 링크 복사", "Copy episode link"), icon: Link2, onSelect: () => void handleCopyEpisodeRoomUrl() },
    { id: "csv", label: bt("회차 점검·질문 CSV", "Export episode CSV"), icon: Download, onSelect: handleExportEpisodeCsv },
    ...(project.isDemo ? [{
      id: "tour",
      label: bt("샘플 둘러보기", "Tour the sample"),
      icon: Compass,
      panel: { children: <ProductionSampleJourneyGuide location="episode-room" episodeId={episode.episodeId} /> },
    }] : []),
  ];
  const hasCuts = aggregate.cutPlans.some((cut) => cut.projectId === aggregate.projectId && cut.episodeId === episode.episodeId);
  const blockingCount = clarifications.filter((thread) => thread.blocking && thread.status === "open").length;
  const questionHash = hash === "#production-episode-questions" || hash.startsWith(`#${episodeQuestionAnchor("")}`);
  const questionSignal = noteJump ? `note-${noteJump.count}` : questionHash ? `hash-${locationKey}` : null;

  return (
    <div data-creator-workflow="production-episode" data-route-ready="production-episode" className="min-h-dvh bg-canvas text-fg">
      <ProductionProjectHeader compact aggregate={aggregate} access={project.access} roleLens={roleLens} onRoleLensChange={setRoleLens} saveState={project.saveState} isDemo={project.isDemo} tools={tools} />
      <div className={cn("mx-auto min-w-0 max-w-full px-4 pb-8 sm:px-6", LAYOUT_TOKENS.width.app)}>
        <div className="flex min-w-0 items-center gap-2">
          <Link
            className="-ms-3 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-fg-2 hover:text-accent"
            aria-label={bt("회차 목록", "Episodes")}
            to={episodeListPath(aggregate.projectId, episode.episodeId, listState, episode.state === "published" || episode.state === "cancelled")}
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
          <h1 title={episodeTitle} className="min-w-0 flex-1 truncate text-xl font-bold tracking-tight text-fg">{episodeTitle}</h1>
          <ProductionPill tone={episodeStateTone(episode.state)}>{episodeStateLabel(episode.state, bt)}</ProductionPill>
        </div>
        {copiedRoomUrl !== "idle" ? <p role="status" className="py-1 text-xs text-fg-2 [word-break:keep-all]">{copiedRoomUrl === "copied" ? bt("회차 룸 링크 복사됨", "Copied link") : bt("복사 실패", "Copy failed")}</p> : null}
        {/* 회차 방의 주인공은 컷 줄이다. 쪽지를 누르면 아래 질문 목록이 펴지며 그 질문으로 간다. */}
        <div className="my-4">{!hasCuts && !sampleLesson ? <ProductionSceneFigure scene="lanternstairs">{bt("아직 컷이 없어요", "No cuts yet")}</ProductionSceneFigure> : null}<EpisodeCutStrip aggregate={aggregate} episodeId={episode.episodeId} clarifications={clarifications} onOpenNote={(threadId) => setNoteJump((current) => ({ threadId, count: (current?.count ?? 0) + 1 }))} /></div>
        {project.notice ? (
          <div className={cn("rounded-xl border px-3 py-2 text-xs [word-break:keep-all]", project.saveState === "error" ? "border-bad/30 bg-bad/10 text-fg" : "border-good/30 bg-good/10 text-fg")} role="status">
            {project.notice}
          </div>
        ) : null}

        {sampleLesson ? (
          <SampleEpisodeBrief key={sampleLesson} episode={episode} plan={plan} compare={searchParams.get("roomView") === "compare"} />
        ) : (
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
        )}

        <p className="mb-1 mt-6 text-xs font-semibold text-fg-3 [word-break:keep-all]">{bt("검토 · 질문", "Review & questions")}</p>
        <div className="border-t border-line">
        <ProductionFold id="production-episode-questions" className="scroll-mt-24" icon={MessageCircleQuestion} label={bt("질문·결정", "Questions & decisions")} count={clarifications.length} testId="episode-room-questions"
          defaultOpen={questionHash} openSignal={questionSignal}
          note={blockingCount ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-bad/15 px-2 py-0.5 text-xs font-semibold text-bad tabular-nums [word-break:keep-all]">
              <span className="size-2 rounded-full bg-bad" aria-hidden="true" />
              {formatI18nTemplate(bt("막힘 {v0}건", "{v0} blocking"), { v0: String(blockingCount) })}
            </span>
          ) : null}>
            {clarifications.length ? (
              <ul className="space-y-2">
                {clarifications.map((thread) => {
                  const blockingOpen = thread.blocking && thread.status === "open";
                  const asker = productionAssignmentName(aggregate, thread.askedByAssignmentId);
                  const owner = productionAssignmentName(aggregate, thread.answerOwnerAssignmentId);
                  return (
                    <li key={thread.id} id={episodeQuestionAnchor(thread.id)} tabIndex={-1} className={cn("scroll-mt-24 border-s-4 py-2 ps-3", blockingOpen ? "border-bad" : "border-line")}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ProductionPill tone={blockingOpen ? "danger" : "neutral"}>
                          {blockingOpen ? bt("진행 막힘", "Blocking") : clarificationCategoryLabel(thread.category, bt)}
                        </ProductionPill>
                        <ProductionPill tone={thread.status === "decision-recorded" ? "success" : "warning"}>{clarificationStatusLabel(thread.status, bt)}</ProductionPill>
                      </div>
                      <p className="mt-2 text-xs font-semibold leading-5 text-fg [word-break:keep-all]">{thread.question}</p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-fg-3">
                        <ProductionAvatar name={asker} size="sm" />
                        {asker} → {owner}
                      </p>
                      {thread.answer ? <p className="mt-2 rounded-lg bg-raised p-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{thread.answer}</p> : null}
                      {blockingOpen ? (
                        <ProductionClarificationAnswer
                          thread={thread}
                          canAnswer={canAnswer(thread)}
                          isDemo={project.isDemo}
                          execute={project.execute}
                          lockedHint={project.isDemo
                            ? formatI18nTemplate(bt("{v0}님(답변 담당)만 기록할 수 있어요. 오른쪽 위 ⋯의 \"보기·권한\"에서 내 역할을 스토리 작가로 바꿔 보세요.", "Only {v0} (answer owner) can record it. Switch your role to Story writer under ⋯ → View & access."), { v0: owner })
                            : formatI18nTemplate(bt("{v0}님(답변 담당)만 기록할 수 있어요.", "Only {v0} (answer owner) can record it."), { v0: owner })}
                        />
                      ) : null}
                      {project.access.edit ? (
                        <div className="mt-2 flex items-center justify-end">
                          <button
                            type="button"
                            data-testid={`convert-clarification-task-${thread.id}`}
                            disabled={convertedThreadIds.includes(thread.id)}
                            onClick={() => void convertClarificationToTask(thread)}
                            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:border-accent hover:text-accent disabled:opacity-50"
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
              <ProductionEmptyState title={bt("열린 질문이 없어요", "No open questions")} description={bt("인계 화면에서 질문을 남기면 여기에 모여요.", "Questions from the handoff show up here.")}
                action={<Link className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} to={productionSurfacePath(aggregate.projectId, "handoff", `episode=${encodeURIComponent(episode.episodeId)}`)}>{bt("인계 화면 열기", "Open handoff")}</Link>} />
            )}
        </ProductionFold>

        <ProductionFold id="production-episode-qc" className="scroll-mt-24" icon={ListChecks} label={bt("공개 전 점검", "Before release")} testId="episode-room-qc" defaultOpen={hash === "#production-episode-qc"} openSignal={hash === "#production-episode-qc" ? locationKey : null}>
          <ProductionEpisodeQcChecklist aggregate={aggregate} episodeId={episode.episodeId} stageGateSummary={stageGateSummary} />
        </ProductionFold>

        <ProductionFold icon={Vote} label={bt("단계 합의 게이트", "Stage consensus gates")} testId="episode-room-stage-gates">
          <LazyStageGatePanel
            projectId={aggregate.projectId}
            episodeId={episode.episodeId}
            members={aggregate.parties
              .filter((party) => party.accountUserId)
              .map((party) => ({
                userId: party.accountUserId as string,
                name: party.internalDisplayName || party.publicDisplayName,
              }))}
            canEdit={project.access.edit}
          />
        </ProductionFold>

        <ProductionFold icon={Bell} label={bt("협업 알림", "Collaboration alerts")} testId="episode-room-alerts">
          <section aria-label={bt("이 회차의 협업 알림", "Collaboration alerts for this episode")}>
            <ProductionCollabInboxSection aggregate={aggregate} actorId={actorId} episodeId={episode.episodeId} />
          </section>
        </ProductionFold>

        <ProductionFold icon={Vote} label={bt("팀 시안 투표 · 결정 기록", "Team option vote · Decision log")} testId="episode-room-team-vote-disclosure">
          <LazyTeamVotePanel
            projectId={aggregate.projectId}
            episodeId={episode.episodeId}
            currentUserId={actorId ?? (project.isDemo ? "demo-viewer" : null)}
            canEdit={project.access.edit}
          />
        </ProductionFold>
        </div>

        <p className="mb-1 mt-6 text-xs font-semibold text-fg-3 [word-break:keep-all]">{bt("진행 · 설정", "Progress & settings")}</p>
        <div className="border-t border-line">
        <ProductionFold icon={Milestone} label={bt("회차 단계", "Episode stages")} testId="episode-room-stages" note={nextFlowStep ? <span className="truncate text-xs font-normal text-fg-2">{nextFlowStep.label}</span> : null}>
          <div className="max-w-full overflow-x-auto snap-x snap-mandatory">
            <FlowProgress
              ariaLabel={bt("회차 진행 단계", "Episode stages")}
              steps={flowProgressSteps}
              nextAction={nextFlowStep ? { label: nextFlowStep.label, href: nextFlowStep.href } : null}
              nextPrefix={bt("다음 작업", "Next step")}
              allDoneLabel={episode.state === "cancelled" ? bt("취소된 회차예요", "This episode is cancelled") : bt("모든 단계를 마쳤어요", "All stages are complete")}
              className="min-w-0 max-w-full [&_ol]:max-w-full [&_ol]:snap-x [&_ol]:snap-mandatory [&_ol>li]:shrink-0 [&_ol>li]:snap-start"
            />
          </div>
          {readiness ? (
            <ProductionPill tone={readiness.ready ? "success" : "danger"}>
              {formatI18nTemplate(bt("인계 준비도 {v0} / 100", "Handoff readiness {v0} / 100"), { v0: readiness.score })}
            </ProductionPill>
          ) : null}
        </ProductionFold>

        <ProductionFold icon={BookOpenText} label={bt("스토리 의도", "Story intent")} testId="episode-room-story">
            {plan ? (
              <div className="space-y-2">
                <div className="rounded-xl border border-accent/30 bg-accent-soft p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-accent">{bt("한 줄 요약", "Logline")}</p>
                  <p className="mt-1.5 text-sm font-semibold leading-6 text-fg [word-break:keep-all]">{plan.logline}</p>
                </div>
                <dl className="space-y-2 text-xs">
                  {[
                    [bt("오프닝", "Opening"), plan.openingHook],
                    [bt("핵심 갈등", "Core conflict"), plan.coreConflict],
                    [bt("전환점", "Turning points"), plan.turningPoints.join(", ")],
                    [bt("다음 화 예고 포인트", "Next-episode hook"), plan.cliffhanger],
                  ].filter(([, value]) => Boolean(value)).map(([label, value]) => (
                    <div key={label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 rounded-lg bg-panel p-2.5">
                      <dt className="text-fg-3 [word-break:keep-all]">{label}</dt>
                      <dd className="text-fg [word-break:keep-all]">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : (
              <ProductionEmptyState title={bt("회차 기획이 없어요", "No episode plan")} description={bt("기획 화면에서 한 줄 요약과 다음 화 예고 포인트를 정하면 여기에 보여요.", "Set a logline and next-episode hook in Planning.")}
                action={<Link className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} to={productionSurfacePath(aggregate.projectId, "planning")}>{bt("기획 화면 열기", "Open planning")}</Link>} />
            )}
        </ProductionFold>

        <ProductionFold icon={GitCompareArrows} label={bt("변경 영향", "Change impact")} count={openChanges.length} testId="episode-room-changes">
              {openChanges.length ? (
                <ul className="space-y-2">
                  {openChanges.map((request) => {
                    const impact = analyzeProductionChangeImpact({ request });
                    return (
                      <li key={request.id} className="rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs [word-break:keep-all]">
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
                <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-fg-3 [word-break:keep-all]">{bt("열린 변경 요청이 없어요.", "No open change requests.")}</p>
              )}
        </ProductionFold>

        <ProductionFold icon={ListChecks} label={bt("꼭 지킬 것·자유로운 것", "Keep vs. free to change")} testId="episode-room-rules">
              {handoff?.instructions.length ? (
                <ul className="space-y-2">
                  {handoff.instructions.map((instruction) => (
                    <li key={instruction.id} className="rounded-xl border border-line bg-panel p-3 [word-break:keep-all]">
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
                <p className="text-xs text-fg-3 [word-break:keep-all]">{bt("넘길 작업 지시가 없어요.", "No handoff instructions.")}</p>
              )}
        </ProductionFold>
        </div>

        <p className="mb-1 mt-6 text-xs font-semibold text-fg-3 [word-break:keep-all]">{bt("연습 · 파일함", "Practice & files")}</p>
        <div className="border-t border-line">
        {!sampleLesson && (
          <EpisodeCorrectionExample
            key={episode.episodeId}
            layer={redlineLayer}
            gate={handoffGate}
            onLayer={selectRedlineLayer}
            onGate={selectHandoffGate}
            initiallyOpen={searchParams.has("redline") || searchParams.has("gate")}
          />
        )}

        <ProductionEpisodeFileBoxDrawer
          aggregate={aggregate}
          episodeId={episode.episodeId}
          compareProcesses={compareProcesses}
          bt={bt}
        />

        <ProductionFold icon={Compass} label={bt("컷 설계 작업대", "Cut planning")} testId="episode-room-cut-planning">
          <ProductionVisualPlanningWorkspace
            aggregate={aggregate}
            execute={project.execute}
            canEdit={project.access.edit}
            initialEpisodeId={episode.episodeId}
            showEpisodeRail={false}
            compact
            defaultView="scroll"
          />
        </ProductionFold>
        </div>
      </div>
    </div>
  );
}
