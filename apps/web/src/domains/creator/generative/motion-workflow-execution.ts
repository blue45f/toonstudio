import { z } from "zod";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { buildMotionPayload, initialMotionFields, type MotionJob, type MotionOperation } from "./motion-production-contract";
import { planMotionWorkflowExecution, type MotionWorkflowDocument, type MotionWorkflowNode } from "./motion-workflow";

const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/u);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/u);
const inputJobSchema = z.object({
  nodeId: identity, jobId: z.string().uuid(), jobFingerprint: fingerprint,
  artifactHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
}).strict();
/** 상태·입력·원본은 기존 제작 원장에만 보관하고 흐름에는 불변 참조만 둔다. */
export const motionWorkflowJobReferenceSchema = z.object({
  workflowId: identity, nodeId: identity, definitionFingerprint: fingerprint,
  inputJobs: z.array(inputJobSchema).max(1), jobId: z.string().uuid(), jobFingerprint: fingerprint,
}).strict();
export type MotionWorkflowJobReference = z.infer<typeof motionWorkflowJobReferenceSchema>;
export type MotionWorkflowReferenceInput = Omit<MotionWorkflowJobReference, "jobId" | "jobFingerprint">;
export interface MotionWorkflowExecutionState {
  readonly scope: string;
  readonly jobs: readonly MotionJob[];
  readonly references: readonly MotionWorkflowJobReference[];
}
export interface MotionWorkflowExecutionPreparation {
  readonly operation: MotionOperation;
  readonly prompt: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly lockedFields: readonly string[];
  readonly reference: MotionWorkflowReferenceInput;
  readonly sources: readonly MotionJob[];
}
const ACTIVE = new Set<MotionJob["state"]>(["submission-unknown", "queued", "running", "ready"]);
export const isActiveMotionWorkflowJob = (job: MotionJob) => ACTIVE.has(job.state);

function semanticNode(node: MotionWorkflowNode) {
  const { label: _label, position: _position, ...value } = node;
  return value;
}
/** 이름·위치·무관한 가지 변경은 기존 실행 결과의 입력을 바꾸지 않는다. */
export function motionWorkflowPathFingerprint(graph: MotionWorkflowDocument, nodeId: string): string {
  const plan = planMotionWorkflowExecution({ graph, targetNodeIds: [nodeId], userInitiated: true });
  const included = new Set(plan.steps.map((step) => step.node.id));
  const nodes = plan.steps.map((step) => semanticNode(step.node)).sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  const edges = graph.edges.filter((edge) => included.has(edge.from) && included.has(edge.to))
    .map(({ from, to, input }) => [from, to, input]).sort((left, right) => JSON.stringify(left) < JSON.stringify(right) ? -1 : JSON.stringify(left) > JSON.stringify(right) ? 1 : 0);
  return sha256HexPortable(new TextEncoder().encode(JSON.stringify([graph.id, nodeId, nodes, edges])));
}
const linkedEdits = ["extend", "expand", "upscale", "restyle", "sound-effect"] as const satisfies readonly MotionOperation[];
type LinkedOperationNode = Extract<MotionWorkflowNode, { kind: "generate" | "edit" }> & {
  operation: "text-to-video" | typeof linkedEdits[number];
};
export function supportsMotionWorkflowExecution(node: MotionWorkflowNode): node is LinkedOperationNode {
  return (node.kind === "generate" || node.kind === "edit") && node.media === "video" && (node.kind === "generate" && node.operation === "text-to-video"
    || node.kind === "edit" && linkedEdits.some((operation) => node.operation === operation));
}

export function motionWorkflowExecutionDefinition(graph: MotionWorkflowDocument, nodeId: string) {
  const plan = planMotionWorkflowExecution({ graph, targetNodeIds: [nodeId], userInitiated: true });
  const selected = plan.steps.find((step) => step.node.id === nodeId);
  if (!selected || !supportsMotionWorkflowExecution(selected.node)
    || selected.node.kind !== "generate" && selected.node.kind !== "edit") {
    throw new Error("이 단계의 원본 연결 실행은 아직 지원하지 않아요. 워크벤치에서 입력을 직접 준비해 주세요.");
  }
  const node = selected.node;
  const operation = node.operation;
  const needsPrompt = operation === "text-to-video" || operation === "extend" || operation === "restyle";
  const allowed = new Set(node.kind === "edit" ? ["source"] : []);
  if (needsPrompt || operation === "sound-effect") allowed.add("prompt");
  if (Object.entries(selected.inputs).some(([port, values]) => values.length > 0 && !allowed.has(port))) {
    throw new Error("이 제작 방식이 받지 않는 이미지·음성·마스크 또는 지시가 연결돼 있어요. 입력을 생략하지 않고 실행을 중단했어요.");
  }
  const promptId = selected.inputs.prompt?.[0]?.nodeId;
  const promptNode = graph.nodes.find((entry) => entry.id === promptId);
  const prompt = promptNode?.kind === "prompt" ? promptNode.text.trim() : "";
  if (needsPrompt && !prompt) throw new Error("이 단계를 실행하려면 장면 설명을 연결해 주세요.");
  if (operation === "sound-effect" && Array.from(prompt).length > 2048) throw new Error("효과음 설명을 2,048자 이내로 줄여 주세요.");
  if (prompt.includes("\u0000")) throw new Error("장면 설명에 사용할 수 없는 문자가 있어요.");
  const sourceId = node.kind === "edit" ? selected.inputs.source?.[0]?.nodeId : undefined;
  return { operation, prompt, sourceId, definitionFingerprint: motionWorkflowPathFingerprint(graph, nodeId) };
}
function isStoredVideo(job: MotionJob | undefined, scope: string): job is MotionJob & { providerId: string; artifact: NonNullable<MotionJob["artifact"]> } {
  return Boolean(job && job.scope === scope && job.kind === "video" && job.state === "completed" && job.providerId && job.artifact?.mime.startsWith("video/"));
}
export function motionWorkflowSourceAssetId(jobId: string): string { return "motion-job:" + z.string().uuid().parse(jobId); }

function sourceJob(graph: MotionWorkflowDocument, nodeId: string, state: MotionWorkflowExecutionState, visiting: Set<string>): MotionJob | null {
  const node = graph.nodes.find((entry) => entry.id === nodeId);
  if (!node) return null;
  if (node.kind === "video") {
    const parsed = z.string().uuid().safeParse(node.assetId.startsWith("motion-job:") ? node.assetId.slice(11) : "");
    const job = parsed.success ? state.jobs.find((entry) => entry.id === parsed.data) : undefined;
    // 수동 선택한 보관 원본은 사용 가능하지만 원래 생성 입력의 일치 증거가 되지는 않는다.
    return isStoredVideo(job, state.scope) ? job : null;
  }
  const job = findNodeJob(graph, nodeId, state, visiting);
  return isStoredVideo(job ?? undefined, state.scope) && !job?.recovered ? job : null;
}
function inputReference(nodeId: string, job: MotionJob): MotionWorkflowJobReference["inputJobs"][number] {
  if (!job.artifact) throw new Error("보관 원본의 검증 기록이 없어요.");
  return { nodeId, jobId: job.id, jobFingerprint: job.fingerprint, artifactHash: job.artifact.hash };
}
function findNodeJob(graph: MotionWorkflowDocument, nodeId: string, state: MotionWorkflowExecutionState, visiting: Set<string>): MotionJob | null {
  if (visiting.has(nodeId)) return null;
  const next = new Set(visiting); next.add(nodeId);
  let definition: ReturnType<typeof motionWorkflowExecutionDefinition>;
  try { definition = motionWorkflowExecutionDefinition(graph, nodeId); } catch { return null; }
  const reference = [...state.references].reverse().find((entry) => entry.workflowId === graph.id && entry.nodeId === nodeId
    && entry.definitionFingerprint === definition.definitionFingerprint);
  if (!reference) return null;
  const source = definition.sourceId ? sourceJob(graph, definition.sourceId, state, next) : null;
  if (definition.sourceId && !source) return null;
  const inputs = definition.sourceId && source ? [inputReference(definition.sourceId, source)] : [];
  if (JSON.stringify(inputs) !== JSON.stringify(reference.inputJobs)) return null;
  const job = state.jobs.find((entry) => entry.id === reference.jobId && entry.scope === state.scope && entry.fingerprint === reference.jobFingerprint);
  return job?.operation === definition.operation ? job : null;
}
export function motionWorkflowJobForNode(graph: MotionWorkflowDocument, nodeId: string, state: MotionWorkflowExecutionState): MotionJob | null {
  return findNodeJob(graph, nodeId, state, new Set());
}
export function prepareMotionWorkflowExecution(graph: MotionWorkflowDocument, nodeId: string, state: MotionWorkflowExecutionState): MotionWorkflowExecutionPreparation {
  const definition = motionWorkflowExecutionDefinition(graph, nodeId);
  const source = definition.sourceId ? sourceJob(graph, definition.sourceId, state, new Set([nodeId])) : null;
  if (definition.sourceId && !source) throw new Error("앞 단계의 원본 저장을 먼저 확인해 주세요. 수동 ID로 복구한 결과는 영상 원본 단계에서 직접 선택해야 해요.");
  if (source?.providerId && !Number.isSafeInteger(Number(source.providerId))) throw new Error("이 공급자 작업 ID는 영상 편집 입력의 정확한 숫자 범위를 넘어요. 원본을 직접 업로드해 주세요.");
  const fields: Record<string, string> = source ? { source_video_id: source.providerId ?? "", video_media_id: "" } : {};
  switch (definition.operation) {
    case "text-to-video":
    case "extend": fields.prompt = definition.prompt; break;
    case "restyle": fields.restyle_prompt = definition.prompt; fields.restyle_id = ""; break;
    case "sound-effect": fields.sound_effect_content = definition.prompt; break;
  }
  // 긴 지시를 잘라 보내거나 지원하지 않는 설정으로 조용히 바꾸지 않는다.
  buildMotionPayload(definition.operation, { ...initialMotionFields(definition.operation), ...fields });
  return { operation: definition.operation, prompt: definition.prompt, fields, lockedFields: Object.keys(fields),
    reference: { workflowId: graph.id, nodeId, definitionFingerprint: definition.definitionFingerprint,
      inputJobs: definition.sourceId && source ? [inputReference(definition.sourceId, source)] : [] }, sources: source ? [source] : [] };
}
export function assertMotionWorkflowSubmission(preparation: MotionWorkflowExecutionPreparation, job: MotionJob): void {
  const expected = buildMotionPayload(preparation.operation, { ...initialMotionFields(preparation.operation), ...preparation.fields });
  if (job.operation !== preparation.operation || preparation.lockedFields.some((field) => job.payload[field] !== expected[field])) {
    throw new Error("흐름의 지시나 원본과 실제 제작 입력이 달라요. 단계를 다시 준비해 주세요.");
  }
}
export function motionWorkflowExportSource(graph: MotionWorkflowDocument, nodeId: string, state: MotionWorkflowExecutionState): { job: MotionJob; requestedFormat: string; formatMatches: boolean } {
  const plan = planMotionWorkflowExecution({ graph, targetNodeIds: [nodeId], userInitiated: true });
  const step = plan.steps.find((entry) => entry.node.id === nodeId);
  const sourceId = step?.inputs.source?.[0]?.nodeId;
  if (step?.node.kind !== "export" || !sourceId) throw new Error("내보낼 원본 단계를 연결해 주세요.");
  const job = sourceJob(graph, sourceId, state, new Set([nodeId]));
  if (!job?.artifact || job.kind !== step.node.media) throw new Error("내보내기 전에 현재 경로의 원본 저장을 확인해 주세요.");
  return { job, requestedFormat: step.node.format, formatMatches: job.artifact.mime === "video/" + step.node.format };
}
