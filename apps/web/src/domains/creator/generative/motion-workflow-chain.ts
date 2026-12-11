import { buildMotionPayload, initialMotionFields, type MotionJob } from "./motion-production-contract";
import type { MotionProductionManager } from "./motion-production-manager";
import { planMotionWorkflowExecution, serializeMotionWorkflow, type MotionWorkflowDocument } from "./motion-workflow";
import {
  assertMotionWorkflowSubmission, isActiveMotionWorkflowJob, motionWorkflowExecutionDefinition, motionWorkflowJobForNode,
  prepareMotionWorkflowExecution,
} from "./motion-workflow-execution";
import { createMotionWorkflowSubmission, type MotionWorkflowSubmissionBoundary } from "./motion-workflow-submission";

type ChainBoundary = Pick<MotionWorkflowSubmissionBoundary, "scope" | "stored" | "current" | "readState" | "bind"> & {
  readonly graph: MotionWorkflowDocument;
  readonly target: string;
  readonly manager: Pick<MotionProductionManager, "getSnapshot" | "start" | "refresh" | "collect" | "original" | "stopWaiting">;
};

const CHANGED = "흐름이나 실행 기록이 바뀌었어요. 다시 확인해 주세요.";
const CHECK_JOB = "기존 작업의 접수와 원본을 확인해 주세요. 자동으로 다시 보내지 않아요.";
const MAX_TASKS = 4;
const MAX_POLLS = 120;

function assertCurrent(boundary: ChainBoundary, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!boundary.current()) throw new DOMException("Aborted", "AbortError");
}

async function read(boundary: ChainBoundary, signal: AbortSignal) {
  assertCurrent(boundary, signal);
  const state = await boundary.readState();
  assertCurrent(boundary, signal);
  const saved = await boundary.stored();
  assertCurrent(boundary, signal);
  if (state.scope !== boundary.scope || !saved || serializeMotionWorkflow(saved) !== serializeMotionWorkflow(boundary.graph)) {
    throw new Error(CHANGED);
  }
  return state;
}

function assertReusable(job: MotionJob) {
  if (job.recovered || !job.providerId || (!isActiveMotionWorkflowJob(job) && job.state !== "completed")
    || job.state === "submission-unknown") throw new Error(CHECK_JOB);
}

/** 신규 접수는 단계별로만 승인한다. 원장과 작업 참조 외에 비용 승인을 영속화하지 않는다. */
export async function reviewMotionChain(boundary: ChainBoundary, signal: AbortSignal) {
  const { graph, target, scope } = boundary;
  const plan = planMotionWorkflowExecution({ graph, targetNodeIds: [target], userInitiated: true });
  const ids = plan.submissionNodeIds;
  if (ids.length < 2 || ids.length > MAX_TASKS) {
    throw new Error("글로 영상 만들기부터 편집까지 2~4단계를 선택해 주세요.");
  }
  const state = await read(boundary, signal);
  if (state.jobs.some((job) => job.state === "submission-unknown")) throw new Error(CHECK_JOB);
  const steps = ids.map((id, index) => {
    const definition = motionWorkflowExecutionDefinition(graph, id);
    if (index === 0 ? definition.operation !== "text-to-video" : definition.sourceId !== ids[index - 1]) {
      throw new Error("글로 만든 영상에 이어 만들기·화면 확장·선명화만 연결할 수 있어요.");
    }
    if (definition.prompt.includes("\u0000")) throw new Error("장면 설명의 내용을 확인해 주세요.");
    const existing = motionWorkflowJobForNode(graph, id, state);
    const refs = state.references.filter((ref) => ref.workflowId === graph.id && ref.nodeId === id);
    // 입력을 바꿔 연결이 끊어진 기록도 자동 재접수로 덮지 않는다.
    if (!existing && refs.some((ref) => ref.definitionFingerprint === definition.definitionFingerprint
      || state.jobs.some((job) => job.id === ref.jobId && isActiveMotionWorkflowJob(job)))) throw new Error(CHECK_JOB);
    if (existing) {
      assertReusable(existing);
      assertMotionWorkflowSubmission(prepareMotionWorkflowExecution(graph, id, state), existing);
    }
    return { id, ...definition, jobId: existing?.id ?? null, providerId: existing?.providerId ?? null,
      fingerprint: existing?.fingerprint ?? null };
  });
  const newIds = steps.filter((step) => !step.jobId).map((step) => step.id);
  if (Math.max(state.jobs.length, state.references.length) + newIds.length > 64) {
    throw new Error("연속 실행 기록을 모두 저장할 공간이 부족해요.");
  }
  return { scope, target, steps, newIds };
}

export type MotionChainReview = Awaited<ReturnType<typeof reviewMotionChain>>;

function waitForPoll(signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, 5000);
    const stop = () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); };
    signal.addEventListener("abort", stop, { once: true });
  });
}

/** 단계별 사전 승인과 요청 건수 한도를 한 번만 소비한다. 재개 시 원장에 있는 작업은 조회만 한다. */
export async function runMotionChain(boundary: ChainBoundary, approval: {
  review: MotionChainReview; approvedNodeIds: readonly string[]; maxSubmissions: number;
  signal: AbortSignal; progress: (index: number) => void;
}) {
  const { graph, manager, scope } = boundary;
  const { signal, maxSubmissions } = approval;
  // 실행기는 작업을 시작하면서 이전 오류를 지운다. 재개할 때는 방금 실행한 작업의 오류만 판정한다.
  const checkResult = () => {
    assertCurrent(boundary, signal);
    if (manager.getSnapshot().error) throw new Error(CHECK_JOB);
  };
  const review = structuredClone(approval.review);
  const allowed = new Set(approval.approvedNodeIds);
  if (maxSubmissions !== review.newIds.length || allowed.size !== review.newIds.length
    || !review.newIds.every((id) => allowed.has(id))) throw new Error("모든 새 작업의 비용과 요청 건수를 확인해 주세요.");
  if (JSON.stringify(review) !== JSON.stringify(await reviewMotionChain(boundary, signal))) throw new Error(CHANGED);
  let previousId: string | null = null;
  let submitted = 0;
  for (const [index, step] of review.steps.entries()) {
    assertCurrent(boundary, signal);
    approval.progress(index);
    const state = await read(boundary, signal);
    const existing = motionWorkflowJobForNode(graph, step.id, state);
    if ((existing?.id ?? null) !== step.jobId || manager.getSnapshot().busy || !manager.getSnapshot().ready) {
      throw new Error(CHANGED);
    }
    let expectedId = step.jobId;
    if (!existing) {
      if (!allowed.delete(step.id) || submitted >= maxSubmissions) throw new Error(CHANGED);
      const preparation = prepareMotionWorkflowExecution(graph, step.id, state);
      if ((preparation.sources[0]?.id ?? null) !== previousId) throw new Error(CHANGED);
      const beforeSubmit = createMotionWorkflowSubmission({
        scope, preparation, stored: boundary.stored, draft: () => ({ graph, dirty: false }),
        current: () => !signal.aborted && boundary.current(), original: manager.original,
        readState: boundary.readState,
        bind: async (ref) => {
          // 같은 원장 잠금 안에서 완료된 다른 탭의 접수까지 점검한다.
          const fresh = await read(boundary, signal);
          if (motionWorkflowJobForNode(graph, step.id, fresh)) throw new Error(CHANGED);
          await boundary.bind(ref);
          expectedId = ref.jobId;
        },
      });
      const operation = preparation.operation;
      const payload = buildMotionPayload(operation, { ...initialMotionFields(operation), ...preparation.fields });
      submitted += 1;
      await manager.start({ operation, payload, costConfirmed: true, signal, beforeSubmit });
      checkResult();
    }
    let polls = 0;
    let collecting = false;
    while (true) {
      const latest = await read(boundary, signal);
      const job = motionWorkflowJobForNode(graph, step.id, latest);
      const snapshot = manager.getSnapshot();
      if (!job || job.id !== expectedId || snapshot.busy || !snapshot.ready) throw new Error(CHECK_JOB);
      assertReusable(job);
      if (job.state === "completed") {
        const original = await manager.original(job.id);
        assertCurrent(boundary, signal);
        if (original?.id !== job.id) throw new Error(CHECK_JOB);
        previousId = job.id;
        break;
      }
      if (collecting || (job.state !== "ready" && polls >= MAX_POLLS)) throw new Error(CHECK_JOB);
      if (job.state !== "ready") {
        await waitForPoll(signal);
        polls += 1;
      } else collecting = true;
      assertCurrent(boundary, signal);
      if (manager.getSnapshot().busy) throw new Error(CHANGED);
      const stop = () => manager.stopWaiting();
      signal.addEventListener("abort", stop, { once: true });
      try {
        if (collecting) await manager.collect(job.id);
        else await manager.refresh(job.id);
        checkResult();
      } finally { signal.removeEventListener("abort", stop); }
    }
  }
  return submitted;
}
