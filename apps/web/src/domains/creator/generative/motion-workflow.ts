import { z } from "zod";

/** 문서에는 로컬 자산 식별자와 제작 지시만 저장한다. 키·파일 URL·공급자 응답은 넣지 않는다. */
export const MOTION_WORKFLOW_LIMITS = Object.freeze({ nodes: 64, edges: 256, documentBytes: 512 * 1024, imageInputs: 8 });
const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/u);
const label = z.string().trim().min(1).max(120);
const operation = z.string().regex(/^[a-z][a-z0-9-]{0,79}$/u);
const media = z.enum(["image", "video", "audio"]);
const format = z.enum(["png", "jpeg", "webp", "mp4", "webm", "wav", "mp3"]);
const common = {
  id: identity,
  label,
  position: z.object({ x: z.number().finite().min(-1_000_000).max(1_000_000), y: z.number().finite().min(-1_000_000).max(1_000_000) }).strict().optional(),
};
const assetId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/u);

export const motionWorkflowNodeSchema = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("prompt"), text: z.string().trim().min(1).max(5000) }).strict(),
  z.object({ ...common, kind: z.literal("image"), assetId }).strict(),
  z.object({ ...common, kind: z.literal("video"), assetId }).strict(),
  z.object({ ...common, kind: z.literal("audio"), assetId }).strict(),
  z.object({ ...common, kind: z.literal("generate"), media, operation }).strict(),
  z.object({ ...common, kind: z.literal("edit"), media, operation }).strict(),
  z.object({ ...common, kind: z.literal("export"), media, format }).strict(),
]);
export const motionWorkflowEdgeSchema = z.object({
  id: identity,
  from: identity,
  to: identity,
  input: z.enum(["prompt", "image", "video", "audio", "source", "mask"]),
}).strict();
const documentSchema = z.object({
  version: z.literal(1),
  id: identity,
  title: label,
  nodes: z.array(motionWorkflowNodeSchema).min(1).max(MOTION_WORKFLOW_LIMITS.nodes),
  edges: z.array(motionWorkflowEdgeSchema).max(MOTION_WORKFLOW_LIMITS.edges),
}).strict();

export type MotionWorkflowNode = z.infer<typeof motionWorkflowNodeSchema>;
export type MotionWorkflowEdge = z.infer<typeof motionWorkflowEdgeSchema>;
export type MotionWorkflowDocument = z.infer<typeof documentSchema>;
export type MotionWorkflowMediaKind = z.infer<typeof media>;
export type MotionWorkflowValueType = MotionWorkflowMediaKind | "text";
export type MotionWorkflowInputName = MotionWorkflowEdge["input"];
export type MotionWorkflowExportFormat = z.infer<typeof format>;
export interface MotionWorkflowInputPort {
  readonly name: MotionWorkflowInputName;
  readonly type: MotionWorkflowValueType;
  readonly minimum: number;
  readonly maximum: number;
}
export interface MotionWorkflowIssue {
  readonly code: "schema" | "duplicate-node" | "duplicate-edge" | "dangling-edge" | "invalid-port" | "type-mismatch" | "input-capacity" | "cycle" | "missing-input" | "invalid-format" | "unknown-node" | "explicit-execution-required" | "document-too-large" | "invalid-json";
  readonly message: string;
  readonly nodeId?: string;
  readonly edgeId?: string;
}
export class MotionWorkflowValidationError extends Error {
  constructor(readonly issues: readonly MotionWorkflowIssue[]) {
    super(issues.map((issue) => issue.message).join(" "));
    this.name = "MotionWorkflowValidationError";
  }
}
export type MotionWorkflowValidation =
  | { readonly ok: true; readonly graph: MotionWorkflowDocument; readonly order: readonly string[] }
  | { readonly ok: false; readonly issues: readonly MotionWorkflowIssue[] };

export const MOTION_WORKFLOW_EXPORT_FORMATS: Readonly<Record<MotionWorkflowMediaKind, readonly MotionWorkflowExportFormat[]>> = {
  image: ["png", "jpeg", "webp"], video: ["mp4", "webm"], audio: ["wav", "mp3"],
};

export function motionWorkflowOutputType(node: MotionWorkflowNode): MotionWorkflowValueType | null {
  switch (node.kind) {
    case "prompt": return "text";
    case "generate":
    case "edit": return node.media;
    case "export": return null;
    default: return node.kind;
  }
}

export function motionWorkflowInputPorts(node: MotionWorkflowNode): readonly MotionWorkflowInputPort[] {
  if (node.kind === "generate") return [
    { name: "prompt", type: "text", minimum: 1, maximum: 1 },
    { name: "image", type: "image", minimum: 0, maximum: MOTION_WORKFLOW_LIMITS.imageInputs },
    { name: "video", type: "video", minimum: 0, maximum: 1 },
    { name: "audio", type: "audio", minimum: 0, maximum: 1 },
  ];
  if (node.kind === "export") return [{ name: "source", type: node.media, minimum: 1, maximum: 1 }];
  if (node.kind === "edit") return [
    { name: "source", type: node.media, minimum: 1, maximum: 1 },
    { name: "prompt", type: "text", minimum: 0, maximum: 1 },
    ...(node.media !== "audio" ? [{ name: "mask" as const, type: "image" as const, minimum: 0, maximum: 1 }] : []),
    ...(node.media === "video" ? [{ name: "audio" as const, type: "audio" as const, minimum: 0, maximum: 1 }] : []),
  ];
  return [];
}

function orderedIds(graph: MotionWorkflowDocument): string[] {
  const rank = new Map(graph.nodes.map((node, index) => [node.id, index]));
  const degree = new Map(graph.nodes.map((node) => [node.id, 0]));
  const children = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!degree.has(edge.from) || !degree.has(edge.to)) continue;
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
    children.set(edge.from, [...(children.get(edge.from) ?? []), edge.to]);
  }
  const ready = graph.nodes.filter((node) => degree.get(node.id) === 0).map((node) => node.id);
  const order: string[] = [];
  while (ready.length) {
    ready.sort((left, right) => (rank.get(left) ?? 0) - (rank.get(right) ?? 0));
    const id = ready.shift();
    if (id === undefined) break;
    order.push(id);
    for (const child of children.get(id) ?? []) {
      const remaining = (degree.get(child) ?? 0) - 1;
      degree.set(child, remaining);
      if (remaining === 0) ready.push(child);
    }
  }
  return order;
}

function graphIssues(graph: MotionWorkflowDocument): MotionWorkflowIssue[] {
  const issues: MotionWorkflowIssue[] = [];
  const nodes = new Map<string, MotionWorkflowNode>();
  const edgeIds = new Set<string>();
  const sourcesByPort = new Map<string, Set<string>>();
  for (const node of graph.nodes) {
    if (nodes.has(node.id)) issues.push({ code: "duplicate-node", nodeId: node.id, message: "같은 식별자의 노드가 둘 이상 있어요." });
    nodes.set(node.id, node);
    if (node.kind === "export" && !MOTION_WORKFLOW_EXPORT_FORMATS[node.media].includes(node.format)) {
      issues.push({ code: "invalid-format", nodeId: node.id, message: "내보내기 파일 형식이 미디어 종류와 맞지 않아요." });
    }
  }
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) issues.push({ code: "duplicate-edge", edgeId: edge.id, message: "같은 식별자의 연결이 둘 이상 있어요." });
    edgeIds.add(edge.id);
    const source = nodes.get(edge.from);
    const target = nodes.get(edge.to);
    if (!source || !target) {
      issues.push({ code: "dangling-edge", edgeId: edge.id, message: "연결이 참조하는 노드를 찾을 수 없어요." });
      continue;
    }
    const port = motionWorkflowInputPorts(target).find((entry) => entry.name === edge.input);
    if (!port) {
      issues.push({ code: "invalid-port", nodeId: target.id, edgeId: edge.id, message: "대상 노드가 받지 않는 입력에 연결했어요." });
      continue;
    }
    if (motionWorkflowOutputType(source) !== port.type) issues.push({ code: "type-mismatch", nodeId: target.id, edgeId: edge.id, message: "연결한 미디어 종류가 입력 형식과 맞지 않아요." });
    const key = JSON.stringify([target.id, port.name]);
    const sources = sourcesByPort.get(key) ?? new Set<string>();
    if (sources.has(source.id)) issues.push({ code: "duplicate-edge", edgeId: edge.id, message: "같은 출력이 같은 입력에 중복 연결됐어요." });
    sources.add(source.id);
    sourcesByPort.set(key, sources);
    if (sources.size > port.maximum) issues.push({ code: "input-capacity", nodeId: target.id, edgeId: edge.id, message: "입력에 연결할 수 있는 노드 수를 넘었어요." });
  }
  if (!issues.length && orderedIds(graph).length !== graph.nodes.length) issues.push({ code: "cycle", message: "실행 순서를 정할 수 없는 순환 연결이 있어요." });
  return issues;
}

/** 초안의 미연결 입력은 보존한다. 실행할 때 선택 경로의 필수 입력을 별도로 검사한다. */
export function validateMotionWorkflow(input: unknown): MotionWorkflowValidation {
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((issue) => ({ code: "schema", message: "워크플로 문서 형식을 확인해 주세요: " + issue.path.map(String).join(".") })) };
  const issues = graphIssues(parsed.data);
  return issues.length ? { ok: false, issues } : { ok: true, graph: parsed.data, order: orderedIds(parsed.data) };
}
export function parseMotionWorkflow(input: unknown): MotionWorkflowDocument {
  const validation = validateMotionWorkflow(input);
  if (!validation.ok) throw new MotionWorkflowValidationError(validation.issues);
  return validation.graph;
}
export function motionWorkflowTopologicalOrder(input: unknown): readonly string[] {
  const validation = validateMotionWorkflow(input);
  if (!validation.ok) throw new MotionWorkflowValidationError(validation.issues);
  return validation.order;
}

function checkedNodeIds(graph: MotionWorkflowDocument, input: readonly string[]): string[] {
  const parsed = z.array(identity).min(1).max(MOTION_WORKFLOW_LIMITS.nodes).safeParse(input);
  if (!parsed.success) throw new MotionWorkflowValidationError([{ code: "unknown-node", message: "대상 노드를 한 개 이상 올바르게 선택해 주세요." }]);
  const known = new Set(graph.nodes.map((node) => node.id));
  const ids = [...new Set(parsed.data)];
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length) throw new MotionWorkflowValidationError(missing.map((nodeId) => ({ code: "unknown-node", nodeId, message: "대상 노드를 찾을 수 없어요." })));
  return ids;
}
function connectedIds(graph: MotionWorkflowDocument, starting: readonly string[], direction: "upstream" | "downstream"): Set<string> {
  const reached = new Set(starting);
  const pending = [...starting];
  while (pending.length) {
    const id = pending.shift();
    for (const edge of graph.edges) {
      const source = direction === "downstream" ? edge.from : edge.to;
      const target = direction === "downstream" ? edge.to : edge.from;
      if (source === id && !reached.has(target)) { reached.add(target); pending.push(target); }
    }
  }
  return reached;
}

/** 변경 노드와 그 결과에 의존하는 하위 노드만 무효화한다. 관계없는 분기는 유지한다. */
export function invalidateMotionWorkflowFrom(input: unknown, changedNodeIds: readonly string[]): readonly string[] {
  const graph = parseMotionWorkflow(input);
  const dirty = connectedIds(graph, checkedNodeIds(graph, changedNodeIds), "downstream");
  return orderedIds(graph).filter((id) => dirty.has(id));
}
export interface MotionWorkflowBinding {
  readonly nodeId: string;
  readonly type: MotionWorkflowValueType;
}
export interface MotionWorkflowStep {
  readonly node: MotionWorkflowNode;
  readonly inputs: Readonly<Partial<Record<MotionWorkflowInputName, readonly MotionWorkflowBinding[]>>>;
  readonly output: MotionWorkflowValueType | null;
}
export interface MotionWorkflowExecutionPlan {
  readonly workflowId: string;
  readonly targetNodeIds: readonly string[];
  readonly steps: readonly MotionWorkflowStep[];
  readonly submissionNodeIds: readonly string[];
}

/** 실행 버튼의 명시적 요청을 계획으로 바꾼다. 외부 요청은 하지 않으며 operation 지원 여부는 실행 어댑터가 별도로 검증한다. */
export function planMotionWorkflowExecution(request: {
  readonly graph: unknown;
  readonly targetNodeIds: readonly string[];
  readonly userInitiated: boolean;
}): MotionWorkflowExecutionPlan {
  if (request.userInitiated !== true) throw new MotionWorkflowValidationError([{ code: "explicit-execution-required", message: "실행할 노드를 선택하고 실행 계획을 요청해 주세요." }]);
  const graph = parseMotionWorkflow(request.graph);
  const targets = checkedNodeIds(graph, request.targetNodeIds);
  const selected = connectedIds(graph, targets, "upstream");
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const steps: MotionWorkflowStep[] = [];
  const issues: MotionWorkflowIssue[] = [];
  for (const id of orderedIds(graph)) {
    if (!selected.has(id)) continue;
    const node = nodes.get(id);
    if (!node) continue;
    const inputs: Partial<Record<MotionWorkflowInputName, MotionWorkflowBinding[]>> = {};
    for (const edge of graph.edges.filter((entry) => entry.to === id)) {
      const source = nodes.get(edge.from);
      const type = source ? motionWorkflowOutputType(source) : null;
      if (type === null) continue;
      const bindings = inputs[edge.input] ?? [];
      bindings.push({ nodeId: edge.from, type });
      inputs[edge.input] = bindings;
    }
    for (const port of motionWorkflowInputPorts(node)) {
      if ((inputs[port.name]?.length ?? 0) < port.minimum) issues.push({ code: "missing-input", nodeId: node.id, message: "실행할 노드에 필요한 입력이 연결되지 않았어요." });
    }
    steps.push({ node, inputs, output: motionWorkflowOutputType(node) });
  }
  if (issues.length) throw new MotionWorkflowValidationError(issues);
  return {
    workflowId: graph.id,
    targetNodeIds: targets,
    steps,
    submissionNodeIds: steps.filter((step) => step.node.kind === "generate" || step.node.kind === "edit").map((step) => step.node.id),
  };
}

function checkDocumentSize(raw: string): void {
  if (raw.length > MOTION_WORKFLOW_LIMITS.documentBytes || new TextEncoder().encode(raw).byteLength > MOTION_WORKFLOW_LIMITS.documentBytes) {
    throw new MotionWorkflowValidationError([{ code: "document-too-large", message: "워크플로 파일은 512KiB 이하여야 해요." }]);
  }
}
export function serializeMotionWorkflow(input: unknown): string {
  const raw = JSON.stringify(parseMotionWorkflow(input), null, 2);
  checkDocumentSize(raw);
  return raw;
}
export function importMotionWorkflow(raw: string): MotionWorkflowDocument {
  if (typeof raw !== "string") throw new MotionWorkflowValidationError([{ code: "invalid-json", message: "워크플로 JSON 문자열이 필요해요." }]);
  checkDocumentSize(raw);
  let value: unknown;
  try { value = JSON.parse(raw); }
  catch { throw new MotionWorkflowValidationError([{ code: "invalid-json", message: "워크플로 JSON 파일을 읽을 수 없어요." }]); }
  return parseMotionWorkflow(value);
}
