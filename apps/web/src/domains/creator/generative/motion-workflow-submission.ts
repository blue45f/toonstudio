import type { IncomingGeneratedVideo } from "./GeneratedClipEditor";
import type { MotionJob } from "./motion-production-contract";
import { assertMotionWorkflowSubmission, motionWorkflowPathFingerprint, prepareMotionWorkflowExecution,
  type MotionWorkflowExecutionPreparation, type MotionWorkflowExecutionState, type MotionWorkflowJobReference } from "./motion-workflow-execution";
import type { MotionWorkflowDocument } from "./motion-workflow";

export interface MotionWorkflowSubmissionBoundary {
  readonly scope: string;
  readonly preparation: MotionWorkflowExecutionPreparation;
  readonly current: () => boolean;
  readonly draft: () => { readonly graph: MotionWorkflowDocument; readonly dirty: boolean };
  readonly stored: () => Promise<MotionWorkflowDocument | null>;
  readonly readState: () => Promise<MotionWorkflowExecutionState>;
  /** 기존 manager.original이 계정·작업·CAS 바이트를 검증한 결과만 전달한다. */
  readonly original: (id: string) => Promise<IncomingGeneratedVideo | null>;
  readonly bind: (reference: MotionWorkflowJobReference) => Promise<void>;
}
async function assertCurrent(boundary: MotionWorkflowSubmissionBoundary): Promise<MotionWorkflowDocument> {
  if (!boundary.current()) throw new DOMException("Aborted", "AbortError");
  const saved = await boundary.stored();
  if (!boundary.current()) throw new DOMException("Aborted", "AbortError");
  const { graph, dirty } = boundary.draft();
  const expected = boundary.preparation.reference;
  if (dirty || !saved || graph.id !== expected.workflowId || saved.id !== expected.workflowId
    || motionWorkflowPathFingerprint(graph, expected.nodeId) !== expected.definitionFingerprint
    || motionWorkflowPathFingerprint(saved, expected.nodeId) !== expected.definitionFingerprint) {
    throw new Error("흐름이 바뀌었거나 저장을 확인하지 못했어요. 현재 흐름을 저장하고 단계를 다시 준비해 주세요.");
  }
  return graph;
}
async function assertCurrentInputs(boundary: MotionWorkflowSubmissionBoundary) {
  const state = await boundary.readState(); const graph = await assertCurrent(boundary);
  if (state.scope !== boundary.scope) throw new Error("다른 계정이나 작품의 실행 기록이에요.");
  const fresh = prepareMotionWorkflowExecution(graph, boundary.preparation.reference.nodeId, state);
  if (JSON.stringify(fresh.reference) !== JSON.stringify(boundary.preparation.reference)) {
    throw new Error("앞 단계의 원본이 바뀌었어요. 새 원본으로 단계를 다시 준비해 주세요.");
  }
}
export async function verifyMotionWorkflowPreparation(boundary: MotionWorkflowSubmissionBoundary): Promise<void> {
  await assertCurrent(boundary);
  await assertCurrentInputs(boundary);
  for (const source of boundary.preparation.sources) {
    const original = await boundary.original(source.id); await assertCurrent(boundary);
    if (!original || original.id !== source.id) throw new Error("다음 단계에 전달할 보관 원본을 검증하지 못했어요.");
  }
  await assertCurrentInputs(boundary);
}
/** 원장 사전 저장 뒤, 비용 요청 직전에 실행한다. 실패하면 기존 manager가 미전송으로 처리한다. */
export function createMotionWorkflowSubmission(boundary: MotionWorkflowSubmissionBoundary) {
  return async (job: MotionJob): Promise<void> => {
    if (job.scope !== boundary.scope) throw new Error("준비한 흐름과 제작 기록의 범위가 달라요.");
    assertMotionWorkflowSubmission(boundary.preparation, job);
    await verifyMotionWorkflowPreparation(boundary);
    await boundary.bind({ ...boundary.preparation.reference, jobId: job.id, jobFingerprint: job.fingerprint });
    await assertCurrent(boundary);
  };
}
