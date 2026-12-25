export const STUDIO_DEPENDENCY_IMPACT_GRAPH_VERSION = 1 as const;

export const STUDIO_DEPENDENCY_IMPACT_LIMITS = Object.freeze({
  maxNodes: 20_000,
  maxEdges: 100_000,
  maxChanges: 64,
  maxSelectedNodes: 20_000,
  maxDiagnostics: 256,
  maxTraversalPairs: 250_000,
  maxIdLength: 160,
  maxLabelLength: 160,
  maxReasonLength: 320,
  maxReworkMinutes: 525_600,
});

export const STUDIO_DEPENDENCY_NODE_KINDS = [
  "work",
  "scene",
  "shot",
  "panel",
  "dialogue",
  "localization",
  "balloon",
  "character",
  "costume",
  "location",
  "asset",
  "component",
  "font",
  "camera",
  "lighting",
  "platform",
  "export-preset",
  "task",
  "approval",
  "other",
] as const;

export type StudioDependencyNodeKind =
  (typeof STUDIO_DEPENDENCY_NODE_KINDS)[number];

export const STUDIO_DEPENDENCY_RELATIONS = [
  "uses",
  "contains",
  "derives-from ",
  "styles-with",
  "renders-with",
  "localizes",
  "exports-with",
  "reviews",
  "replaces",
] as const;

export type StudioDependencyRelation =
  (typeof STUDIO_DEPENDENCY_RELATIONS)[number];

export type StudioDependencyApprovalState =
  | "draft"
  | "in-review"
  | "approved";

export interface StudioDependencyNode {
  readonly id: string;
  readonly kind: StudioDependencyNodeKind;
  readonly label: string;
  readonly approval: StudioDependencyApprovalState;
  readonly reworkMinutes: number;
  readonly assigneeId?: string | null;
  readonly version?: string | null;
}

export interface StudioDependencyEdge {
  /** Stable ID of the source object whose change can propagate. */
  readonly dependencyId: string;
  /** Stable ID of the object that consumes or derives from the dependency. */
  readonly dependentId: string;
  readonly relation: StudioDependencyRelation;
  readonly reason?: string;
}

export interface StudioDependencyImpactGraphInput {
  readonly nodes: readonly StudioDependencyNode[];
  readonly edges: readonly StudioDependencyEdge[];
}

export type StudioDependencyGraphDiagnosticCode =
  | "DANGLING_DEPENDENCY"
  | "DANGLING_DEPENDENT"
  | "DUPLICATE_EDGE"
  | "SELF_DEPENDENCY"
  | "DEPENDENCY_CYCLE"
  | "DIAGNOSTIC_LIMIT_APPLIED";

export interface StudioDependencyGraphDiagnostic {
  readonly code: StudioDependencyGraphDiagnosticCode;
  readonly message: string;
  readonly nodeIds: readonly string[];
}

export interface StudioDependencyImpactGraph {
  readonly version: typeof STUDIO_DEPENDENCY_IMPACT_GRAPH_VERSION;
  readonly nodes: readonly StudioDependencyNode[];
  readonly edges: readonly StudioDependencyEdge[];
  readonly diagnostics: readonly StudioDependencyGraphDiagnostic[];
}

export type StudioDependencyImpactGraphErrorCode =
  | "INVALID_GRAPH"
  | "GRAPH_LIMIT_EXCEEDED"
  | "DUPLICATE_NODE"
  | "INVALID_CHANGE"
  | "UNKNOWN_CHANGE_NODE"
  | "INVALID_SELECTION";

export class StudioDependencyImpactGraphError extends Error {
  readonly code: StudioDependencyImpactGraphErrorCode;

  constructor(code: StudioDependencyImpactGraphErrorCode, message: string) {
    super(message);
    this.name = "StudioDependencyImpactGraphError";
    this.code = code;
  }
}

export const STUDIO_IMPACT_CHANGE_KINDS = [
  "style",
  "content",
  "replacement",
  "specification",
  "deletion",
  "license",
] as const;

export type StudioImpactChangeKind =
  (typeof STUDIO_IMPACT_CHANGE_KINDS)[number];

export interface StudioImpactChange {
  readonly nodeId: string;
  readonly kind: StudioImpactChangeKind;
  readonly reason?: string;
}

export type StudioImpactSeverity = "low" | "medium" | "high" | "critical";

export interface StudioImpactPath {
  readonly rootNodeId: string;
  readonly nodeIds: readonly string[];
  readonly relations: readonly StudioDependencyRelation[];
}

export interface StudioImpactItem {
  readonly node: StudioDependencyNode;
  readonly depth: number;
  readonly severity: StudioImpactSeverity;
  readonly changeKinds: readonly StudioImpactChangeKind[];
  readonly reasons: readonly string[];
  readonly paths: readonly StudioImpactPath[];
  readonly requiresApprovalReview: boolean;
  readonly estimatedReworkMinutes: number;
}

export interface StudioImpactChangedNode {
  readonly node: StudioDependencyNode;
  readonly changeKinds: readonly StudioImpactChangeKind[];
  readonly reasons: readonly string[];
}

export interface StudioImpactAssigneeSummary {
  readonly assigneeId: string;
  readonly nodeIds: readonly string[];
  readonly estimatedReworkMinutes: number;
}

export interface StudioDependencyImpactPreview {
  readonly graphVersion: typeof STUDIO_DEPENDENCY_IMPACT_GRAPH_VERSION;
  readonly changed: readonly StudioImpactChangedNode[];
  readonly impacts: readonly StudioImpactItem[];
  readonly severityCounts: Readonly<Record<StudioImpactSeverity, number>>;
  readonly kindCounts: Readonly<Partial<Record<StudioDependencyNodeKind, number>>>;
  readonly approvedImpactCount: number;
  readonly totalEstimatedReworkMinutes: number;
  readonly assignees: readonly StudioImpactAssigneeSummary[];
  readonly unaffectedNodeCount: number;
  readonly truncated: boolean;
  readonly graphDiagnostics: readonly StudioDependencyGraphDiagnostic[];
}

export interface PreviewStudioDependencyImpactOptions {
  readonly maxImpacts?: number;
}

export type StudioImpactApplicationMode = "all" | "selected";

export interface PlanStudioImpactApplicationOptions {
  readonly mode: StudioImpactApplicationMode;
  readonly selectedNodeIds?: readonly string[];
  /** Approved consumers are held for explicit review by default. */
  readonly includeApproved?: boolean;
}

export type StudioImpactSkipReason = "not-selected" | "approved";

export interface StudioImpactSkippedNode {
  readonly nodeId: string;
  readonly reason: StudioImpactSkipReason;
}

export interface StudioImpactTask {
  readonly id: string;
  readonly nodeId: string;
  readonly title: string;
  readonly assigneeId: string | null;
  readonly estimatedReworkMinutes: number;
  readonly triggerNodeIds: readonly string[];
  readonly severity: StudioImpactSeverity;
}

export interface StudioImpactNotification {
  readonly assigneeId: string;
  readonly nodeIds: readonly string[];
  readonly estimatedReworkMinutes: number;
}

export interface StudioImpactApplicationPlan {
  readonly mode: StudioImpactApplicationMode;
  readonly includeApproved: boolean;
  readonly applyNodeIds: readonly string[];
  readonly skipped: readonly StudioImpactSkippedNode[];
  readonly reviewRequiredNodeIds: readonly string[];
  readonly unknownSelectedNodeIds: readonly string[];
  readonly tasks: readonly StudioImpactTask[];
  readonly notifications: readonly StudioImpactNotification[];
  readonly estimatedReworkMinutes: number;
  readonly unaffectedNodeCount: number;
}

const NODE_KIND_SET = new Set<string>(STUDIO_DEPENDENCY_NODE_KINDS);
const RELATION_SET = new Set<string>(STUDIO_DEPENDENCY_RELATIONS);
const APPROVAL_SET = new Set<string>(["draft", "in-review", "approved"]);
export const CHANGE_KIND_SET = new Set<string>(STUDIO_IMPACT_CHANGE_KINDS);
const FORBIDDEN_IDS = new Set(["__proto__", "prototype", "constructor"]);

export const CHANGE_STRENGTH: Readonly<Record<StudioImpactChangeKind, number>> = {
  style: 1,
  content: 2,
  replacement: 3,
  specification: 3,
  deletion: 4,
  license: 4,
};

export const SEVERITY_ORDER: Readonly<Record<StudioImpactSeverity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function fail(
  code: StudioDependencyImpactGraphErrorCode,
  message: string,
): never {
  throw new StudioDependencyImpactGraphError(code, message);
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

export function canonicalText(
  value: unknown,
  label: string,
  maximumLength: number,
  options: { allowEmpty?: boolean; forbidPrototypeKey?: boolean } = {},
): string {
  if (
    typeof value !== "string"
    || value !== value.trim()
    || (!options.allowEmpty && value.length === 0)
    || value.length > maximumLength
    || hasControlCharacters(value)
    || (options.forbidPrototypeKey && FORBIDDEN_IDS.has(value))
  ) {
    fail("INVALID_GRAPH", `${label} 값이 올바르지 않아요.`);
  }
  return value;
}

export function canonicalOptionalText(
  value: unknown,
  label: string,
  maximumLength: number,
): string | undefined {
  if (value === undefined) return undefined;
  return canonicalText(value, label, maximumLength);
}

export function canonicalNode(raw: StudioDependencyNode, index: number): StudioDependencyNode {
  const id = canonicalText(
    raw?.id,
    `nodes[${index}].id`,
    STUDIO_DEPENDENCY_IMPACT_LIMITS.maxIdLength,
    { forbidPrototypeKey: true },
  );
  const label = canonicalText(
    raw?.label,
    `nodes[${index}].label`,
    STUDIO_DEPENDENCY_IMPACT_LIMITS.maxLabelLength,
  );
  if (!NODE_KIND_SET.has(raw?.kind)) {
    fail("INVALID_GRAPH", `nodes[${index}].kind 값이 올바르지 않아요.`);
  }
  if (!APPROVAL_SET.has(raw?.approval)) {
    fail("INVALID_GRAPH", `nodes[${index}].approval 값이 올바르지 않아요.`);
  }
  if (
    !Number.isSafeInteger(raw?.reworkMinutes)
    || raw.reworkMinutes < 0
    || raw.reworkMinutes > STUDIO_DEPENDENCY_IMPACT_LIMITS.maxReworkMinutes
  ) {
    fail("INVALID_GRAPH", `nodes[${index}].reworkMinutes 값이 올바르지 않아요.`);
  }
  const assigneeId =
    raw.assigneeId === null || raw.assigneeId === undefined
      ? raw.assigneeId
      : canonicalText(
          raw.assigneeId,
          `nodes[${index}].assigneeId`,
          STUDIO_DEPENDENCY_IMPACT_LIMITS.maxIdLength,
          { forbidPrototypeKey: true },
        );
  const version =
    raw.version === null || raw.version === undefined
      ? raw.version
      : canonicalText(
          raw.version,
          `nodes[${index}].version`,
          STUDIO_DEPENDENCY_IMPACT_LIMITS.maxIdLength,
        );
  return Object.freeze({
    id,
    kind: raw.kind,
    label,
    approval: raw.approval,
    reworkMinutes: raw.reworkMinutes,
    ...(assigneeId !== undefined ? { assigneeId } : {}),
    ...(version !== undefined ? { version } : {}),
  });
}

export function canonicalEdge(raw: StudioDependencyEdge, index: number): StudioDependencyEdge {
  const dependencyId = canonicalText(
    raw?.dependencyId,
    `edges[${index}].dependencyId`,
    STUDIO_DEPENDENCY_IMPACT_LIMITS.maxIdLength,
    { forbidPrototypeKey: true },
  );
  const dependentId = canonicalText(
    raw?.dependentId,
    `edges[${index}].dependentId`,
    STUDIO_DEPENDENCY_IMPACT_LIMITS.maxIdLength,
    { forbidPrototypeKey: true },
  );
  if (!RELATION_SET.has(raw?.relation)) {
    fail("INVALID_GRAPH", `edges[${index}].relation 값이 올바르지 않아요.`);
  }
  const reason = canonicalOptionalText(
    raw.reason,
    `edges[${index}].reason`,
    STUDIO_DEPENDENCY_IMPACT_LIMITS.maxReasonLength,
  );
  return Object.freeze({
    dependencyId,
    dependentId,
    relation: raw.relation,
    ...(reason ? { reason } : {}),
  });
}

export function freezeDiagnostic(
  code: StudioDependencyGraphDiagnosticCode,
  message: string,
  nodeIds: readonly string[],
): StudioDependencyGraphDiagnostic {
  return Object.freeze({
    code,
    message,
    nodeIds: Object.freeze([...nodeIds].sort()),
  });
}

function adjacencyFor(
  nodeIds: readonly string[],
  edges: readonly StudioDependencyEdge[],
  reverse: boolean,
): Map<string, string[]> {
  const adjacency = new Map(nodeIds.map((nodeId) => [nodeId, [] as string[]]));
  for (const edge of edges) {
    const from = reverse ? edge.dependentId : edge.dependencyId;
    const to = reverse ? edge.dependencyId : edge.dependentId;
    adjacency.get(from)?.push(to);
  }
  for (const values of adjacency.values()) values.sort();
  return adjacency;
}

function finishingOrder(
  nodeIds: readonly string[],
  adjacency: ReadonlyMap<string, readonly string[]>,
): string[] {
  const visited = new Set<string>();
  const order: string[] = [];
  for (const root of nodeIds) {
    if (visited.has(root)) continue;
    visited.add(root);
    const stack: Array<{ nodeId: string; next: number }> = [
      { nodeId: root, next: 0 },
    ];
    while (stack.length > 0) {
      const frame = stack.at(-1)!;
      const children = adjacency.get(frame.nodeId) ?? [];
      const child = children[frame.next];
      if (child !== undefined) {
        frame.next += 1;
        if (!visited.has(child)) {
          visited.add(child);
          stack.push({ nodeId: child, next: 0 });
        }
        continue;
      }
      order.push(frame.nodeId);
      stack.pop();
    }
  }
  return order;
}

export function dependencyCycles(
  nodeIds: readonly string[],
  edges: readonly StudioDependencyEdge[],
): string[][] {
  const forward = adjacencyFor(nodeIds, edges, false);
  const reverse = adjacencyFor(nodeIds, edges, true);
  const order = finishingOrder(nodeIds, forward);
  const assigned = new Set<string>();
  const cycles: string[][] = [];

  for (let orderIndex = order.length - 1; orderIndex >= 0; orderIndex -= 1) {
    const root = order[orderIndex]!;
    if (assigned.has(root)) continue;
    assigned.add(root);
    const component: string[] = [];
    const stack = [root];
    while (stack.length > 0) {
      const nodeId = stack.pop()!;
      component.push(nodeId);
      for (const child of reverse.get(nodeId) ?? []) {
        if (assigned.has(child)) continue;
        assigned.add(child);
        stack.push(child);
      }
    }
    if (component.length > 1) cycles.push(component.sort());
  }
  return cycles.sort((left, right) => left[0]!.localeCompare(right[0]!));
}
