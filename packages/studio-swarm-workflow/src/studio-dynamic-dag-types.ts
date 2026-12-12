/**
 * ToonStudio Dynamic DAG Workflow & Swarm Orchestration Contracts
 */

export const STUDIO_SWARM_ROLE_LANES = [
  "story-planner",
  "bg3d-architect",
  "drawing-wasm-kernel",
  "crdt-committer",
  "rights-auditor",
  "adversarial-evaluator",
] as const;

export type StudioSwarmRoleLane = (typeof STUDIO_SWARM_ROLE_LANES)[number];

export type StudioDagNodeStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export type CowBranchStatus = "active" | "committed" | "discarded";

export type StudioSwarmErrorCode =
  | "CYCLE_DETECTED"
  | "DUPLICATE_NODE_ID"
  | "MISSING_DEPENDENCY"
  | "INVALID_SUBGRAPH_TARGET"
  | "DYNAMIC_NODE_CAP_EXCEEDED"
  | "NODE_TIMEOUT_EXCEEDED"
  | "EVALUATOR_TIMEOUT_EXCEEDED"
  | "WORKFLOW_DEADLINE_EXCEEDED"
  | "WORKFLOW_ABORTED"
  | "ADVERSARIAL_GATE_EXHAUSTED"
  | "COW_BRANCH_SEALED"
  | "NODE_EXECUTION_FAILED";

export interface StudioDagEdge {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly dynamicOriginNodeId?: string;
}

export interface DeterministicSlaBudget {
  readonly nodeTimeoutMs: number;
  readonly workflowDeadlineMs: number;
  readonly maxConcurrency: number;
  readonly maxDynamicNodes: number;
  readonly roleLaneConcurrencyCaps?: Partial<
    Readonly<Record<StudioSwarmRoleLane, number>>
  >;
}

export interface CowStatePatch {
  readonly updatedEntries: Readonly<Record<string, unknown>>;
  readonly deletedKeys: readonly string[];
}

export interface CowBranchLifecycleRecord {
  readonly branchId: string;
  readonly ownerNodeId: string;
  readonly attempt: number;
  readonly baseRevision: number;
  readonly committedRevision: number | null;
  readonly status: CowBranchStatus;
  readonly mutatedKeys: readonly string[];
  readonly discardReason?: string;
  readonly createdAtMs: number;
  readonly sealedAtMs: number | null;
}

export interface CowMemoryBranchHandle<
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly branchId: string;
  readonly ownerNodeId: string;
  readonly attempt: number;
  readonly baseRevision: number;
  readonly status: CowBranchStatus;
  read<TKey extends keyof TState>(key: TKey): TState[TKey] | undefined;
  readValue<TValue = unknown>(key: string): TValue | undefined;
  write<TKey extends keyof TState>(key: TKey, value: TState[TKey]): void;
  writeValue(key: string, value: unknown): void;
  delete(key: keyof TState | string): void;
  has(key: keyof TState | string): boolean;
  snapshot(): Readonly<TState>;
  diffPatch(): CowStatePatch;
  forkChildBranch(subOwnerId: string): CowMemoryBranchHandle<TState>;
}

export type AdversarialVerdictDecision = "approve" | "reject";
export type AdversarialDefectSeverity = "critical" | "major" | "minor";

export interface AdversarialDefectFinding {
  readonly code: string;
  readonly severity: AdversarialDefectSeverity;
  readonly summary: string;
  readonly remediationHint: string;
}

export interface AdversarialEvaluationVerdict {
  readonly decision: AdversarialVerdictDecision;
  readonly score: number;
  readonly defects: readonly AdversarialDefectFinding[];
  readonly evaluatorSummary?: string;
}

export interface AdversarialEvaluatorContext<
  TOutput = unknown,
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly targetNodeId: string;
  readonly evaluatorId: string;
  readonly evaluatorRoleLane: "adversarial-evaluator";
  readonly round: number;
  readonly maxRepairRounds: number;
  readonly passThreshold: number;
  readonly candidateOutput: TOutput;
  readonly candidateBranch: CowMemoryBranchHandle<TState>;
  readonly priorDefects: readonly AdversarialDefectFinding[];
  readonly signal: AbortSignal;
}

export interface AdversarialGatePolicy<
  TOutput = unknown,
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly evaluatorId: string;
  readonly maxRepairRounds: number;
  readonly passThreshold: number;
  readonly evaluatorTimeoutMs?: number;
  readonly evaluate: (
    context: AdversarialEvaluatorContext<TOutput, TState>,
  ) => Promise<AdversarialEvaluationVerdict> | AdversarialEvaluationVerdict;
}

export interface DynamicSubgraphSpec<
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly subgraphId: string;
  readonly reason: string;
  readonly nodes: readonly StudioDagNodeDefinition<unknown, TState>[];
  readonly edges?: readonly StudioDagEdge[];
  readonly rewireDownstreamThroughNodeId?: string;
}

export interface DynamicSubgraphInjectionResult {
  readonly subgraphId: string;
  readonly originNodeId: string;
  readonly insertedNodeIds: readonly string[];
  readonly insertedEdges: readonly StudioDagEdge[];
  readonly rewiredEdges: readonly StudioDagEdge[];
  readonly topologicalOrder: readonly string[];
}

export interface StudioDagNodeExecutionContext<
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly workflowId: string;
  readonly nodeId: string;
  readonly roleLane: StudioSwarmRoleLane;
  readonly attempt: number;
  readonly repairFeedback: readonly AdversarialDefectFinding[];
  readonly dependencyOutputs: ReadonlyMap<string, unknown>;
  readonly cowBranch: CowMemoryBranchHandle<TState>;
  readonly effectiveTimeoutMs: number;
  readonly signal: AbortSignal;
  readonly spawnSubgraph: (
    spec: DynamicSubgraphSpec<TState>,
  ) => DynamicSubgraphInjectionResult;
}

export interface StudioDagNodeDefinition<
  TOutput = unknown,
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly id: string;
  readonly label: string;
  readonly roleLane: StudioSwarmRoleLane;
  readonly dependencies?: readonly string[];
  readonly timeoutMs?: number;
  readonly adversarialGate?: AdversarialGatePolicy<TOutput, TState>;
  readonly execute: (
    context: StudioDagNodeExecutionContext<TState>,
  ) => Promise<TOutput> | TOutput;
}

export interface StudioDagNodeRunRecord {
  readonly nodeId: string;
  readonly label: string;
  readonly roleLane: StudioSwarmRoleLane;
  readonly status: StudioDagNodeStatus;
  readonly attempts: number;
  readonly durationMs: number;
  readonly dynamicallySpawnedBy: string | null;
  readonly finalVerdict: AdversarialEvaluationVerdict | null;
  readonly committedBranchId: string | null;
  readonly errorCode?: StudioSwarmErrorCode;
  readonly errorMessage?: string;
}

export interface StudioSwarmExecutionMetrics {
  readonly totalDurationMs: number;
  readonly cumulativeNodeWorkMs: number;
  readonly parallelSpeedupRatio: number;
  readonly peakConcurrency: number;
  readonly totalNodesRegistered: number;
  readonly completedNodeCount: number;
  readonly dynamicSubgraphsInjected: number;
  readonly dynamicNodesInjected: number;
  readonly adversarialEvaluationsRun: number;
  readonly adversarialRepairsExecuted: number;
  readonly cowBranchesCommitted: number;
  readonly cowBranchesDiscarded: number;
}

export interface StudioSwarmWorkflowInput<
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly workflowId: string;
  readonly initialState: TState;
  readonly nodes: readonly StudioDagNodeDefinition<unknown, TState>[];
  readonly edges?: readonly StudioDagEdge[];
  readonly slaBudget?: Partial<DeterministicSlaBudget>;
  readonly signal?: AbortSignal;
}

export interface StudioSwarmExecutionResult<
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly workflowId: string;
  readonly status: "completed" | "failed" | "aborted";
  readonly finalState: Readonly<TState>;
  readonly finalRevision: number;
  readonly topologicalExecutionOrder: readonly string[];
  readonly nodeOutputs: ReadonlyMap<string, unknown>;
  readonly nodeRecords: ReadonlyMap<string, StudioDagNodeRunRecord>;
  readonly branchAuditLedger: readonly CowBranchLifecycleRecord[];
  readonly metrics: StudioSwarmExecutionMetrics;
  readonly failure?: {
    readonly code: StudioSwarmErrorCode;
    readonly message: string;
    readonly nodeId?: string;
  };
}
