/**
 * ToonStudio Dynamic DAG & Swarm Orchestration Engine (`StudioDynamicSwarmOrchestrator`).
 */

import {
  IsolatedCowBranch,
  MainlineCowStore,
  StudioSwarmWorkflowError,
  dagEdgeKey,
  nowPerfMs,
  runWithTimeoutAndAbort,
  verifyAcyclicTopologicalOrder,
} from "./studio-cow-memory-branch";

import type {
  AdversarialDefectFinding,
  AdversarialEvaluationVerdict,
  DeterministicSlaBudget,
  DynamicSubgraphInjectionResult,
  DynamicSubgraphSpec,
  StudioDagEdge,
  StudioDagNodeDefinition,
  StudioDagNodeRunRecord,
  StudioDagNodeStatus,
  StudioSwarmErrorCode,
  StudioSwarmExecutionResult,
  StudioSwarmWorkflowInput,
} from "./studio-dynamic-dag-types";

export { StudioSwarmWorkflowError, verifyAcyclicTopologicalOrder };

const DEFAULT_SLA: DeterministicSlaBudget = {
  nodeTimeoutMs: 15_000,
  workflowDeadlineMs: 120_000,
  maxConcurrency: 8,
  maxDynamicNodes: 128,
};

interface InternalSlot<TState extends Record<string, unknown>> {
  readonly def: StudioDagNodeDefinition<unknown, TState>;
  readonly spawnedBy: string | null;
  status: StudioDagNodeStatus;
  attempts: number;
  durationMs: number;
  finalVerdict: AdversarialEvaluationVerdict | null;
  committedBranchId: string | null;
  errorCode?: StudioSwarmErrorCode;
  errorMessage?: string;
}

export class StudioDynamicSwarmOrchestrator<
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  async execute(
    input: StudioSwarmWorkflowInput<TState>,
  ): Promise<StudioSwarmExecutionResult<TState>> {
    const startedAt = nowPerfMs();
    const sla: DeterministicSlaBudget = { ...DEFAULT_SLA, ...input.slaBudget };
    const cow = new MainlineCowStore<TState>(input.initialState);

    const nodes = new Map<string, InternalSlot<TState>>();
    const edges = new Map<string, StudioDagEdge>();
    const incoming = new Map<string, Set<string>>();
    const outgoing = new Map<string, Set<string>>();
    const inDegree = new Map<string, number>();
    const outputs = new Map<string, unknown>();
    const completedOrder: string[] = [];
    const activeBranches = new Set<IsolatedCowBranch<TState>>();

    let dynamicSubgraphsInjected = 0;
    let dynamicNodesInjected = 0;
    let adversarialEvaluationsRun = 0;
    let adversarialRepairsExecuted = 0;
    let cowBranchesCommitted = 0;
    let cowBranchesDiscarded = 0;
    let peakConcurrency = 0;
    let cumulativeNodeWorkMs = 0;

    const addEdgeInternal = (edge: StudioDagEdge): void => {
      const key = dagEdgeKey(edge.from, edge.to);
      if (edges.has(key)) return;
      edges.set(key, edge);
      outgoing.get(edge.from)?.add(edge.to);
      incoming.get(edge.to)?.add(edge.from);
      const fromSlot = nodes.get(edge.from);
      if (!fromSlot || fromSlot.status !== "completed") {
        inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
      }
    };

    try {
      for (const def of input.nodes) {
        if (nodes.has(def.id)) {
          throw new StudioSwarmWorkflowError(
            "DUPLICATE_NODE_ID",
            `Duplicate node ID "${def.id}"`,
            def.id,
          );
        }
        nodes.set(def.id, {
          def,
          spawnedBy: null,
          status: "pending",
          attempts: 0,
          durationMs: 0,
          finalVerdict: null,
          committedBranchId: null,
        });
        incoming.set(def.id, new Set());
        outgoing.set(def.id, new Set());
        inDegree.set(def.id, 0);
      }

      const initialEdges: StudioDagEdge[] = [...(input.edges ?? [])];
      for (const def of input.nodes) {
        for (const dep of def.dependencies ?? []) {
          initialEdges.push({ from: dep, to: def.id });
        }
      }
      for (const e of initialEdges) {
        if (!nodes.has(e.from) || !nodes.has(e.to)) {
          throw new StudioSwarmWorkflowError(
            "MISSING_DEPENDENCY",
            `Edge "${e.from} -> ${e.to}" references unknown node.`,
          );
        }
        addEdgeInternal(e);
      }

      const topo = verifyAcyclicTopologicalOrder(
        Array.from(nodes.keys()),
        Array.from(edges.values()),
      );
      if (!topo.ok) {
        throw new StudioSwarmWorkflowError(
          "CYCLE_DETECTED",
          `Initial DAG cycle: ${topo.cyclePath.join(" -> ")}`,
        );
      }
    } catch (initErr) {
      const failure =
        initErr instanceof StudioSwarmWorkflowError
          ? {
              code: initErr.code,
              message: initErr.message,
              ...(initErr.nodeId ? { nodeId: initErr.nodeId } : {}),
            }
          : { code: "NODE_EXECUTION_FAILED" as const, message: String(initErr) };
      return this.buildResult(
        input.workflowId,
        "failed",
        cow,
        completedOrder,
        outputs,
        nodes,
        nowPerfMs() - startedAt,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        failure,
      );
    }

    const masterAbort = new AbortController();
    const onExternalAbort = (): void => {
      masterAbort.abort(
        new StudioSwarmWorkflowError(
          "WORKFLOW_ABORTED",
          String(input.signal?.reason ?? "External AbortSignal triggered"),
        ),
      );
    };
    if (input.signal?.aborted) {
      onExternalAbort();
    } else {
      input.signal?.addEventListener("abort", onExternalAbort, { once: true });
    }

    const deadlineTimer = setTimeout(() => {
      masterAbort.abort(
        new StudioSwarmWorkflowError(
          "WORKFLOW_DEADLINE_EXCEEDED",
          `Workflow "${input.workflowId}" exceeded deadline (${sla.workflowDeadlineMs}ms).`,
        ),
      );
    }, sla.workflowDeadlineMs);

    const injectDynamicSubgraph = (
      originNodeId: string,
      spec: DynamicSubgraphSpec<TState>,
    ): DynamicSubgraphInjectionResult => {
      if (dynamicNodesInjected + spec.nodes.length > sla.maxDynamicNodes) {
        throw new StudioSwarmWorkflowError(
          "DYNAMIC_NODE_CAP_EXCEEDED",
          `Dynamic node cap (${sla.maxDynamicNodes}) exceeded by subgraph "${spec.subgraphId}".`,
          originNodeId,
        );
      }
      const specIds = new Set<string>();
      for (const n of spec.nodes) {
        if (nodes.has(n.id) || specIds.has(n.id)) {
          throw new StudioSwarmWorkflowError(
            "DUPLICATE_NODE_ID",
            `Subgraph "${spec.subgraphId}" duplicates node "${n.id}".`,
            originNodeId,
          );
        }
        specIds.add(n.id);
      }
      if (
        spec.rewireDownstreamThroughNodeId &&
        !specIds.has(spec.rewireDownstreamThroughNodeId)
      ) {
        throw new StudioSwarmWorkflowError(
          "INVALID_SUBGRAPH_TARGET",
          `Rewire target "${spec.rewireDownstreamThroughNodeId}" must belong to subgraph "${spec.subgraphId}".`,
          originNodeId,
        );
      }

      const candidateNodeIds = [...nodes.keys(), ...specIds];
      const candidateEdges = new Map<string, StudioDagEdge>(edges);
      const insertedEdges: StudioDagEdge[] = [];
      const rewiredEdges: StudioDagEdge[] = [];

      const rawSubEdges: StudioDagEdge[] = [...(spec.edges ?? [])];
      for (const n of spec.nodes) {
        const deps =
          n.dependencies && n.dependencies.length > 0 ? n.dependencies : [originNodeId];
        for (const dep of deps) {
          rawSubEdges.push({
            from: dep,
            to: n.id,
            dynamicOriginNodeId: originNodeId,
          });
        }
      }

      for (const e of rawSubEdges) {
        if (!nodes.has(e.from) && !specIds.has(e.from)) {
          throw new StudioSwarmWorkflowError(
            "MISSING_DEPENDENCY",
            `Subgraph "${spec.subgraphId}" references missing dependency "${e.from}".`,
            originNodeId,
          );
        }
        if (!nodes.has(e.to) && !specIds.has(e.to)) {
          throw new StudioSwarmWorkflowError(
            "MISSING_DEPENDENCY",
            `Subgraph "${spec.subgraphId}" references missing target "${e.to}".`,
            originNodeId,
          );
        }
        const k = dagEdgeKey(e.from, e.to);
        if (!candidateEdges.has(k)) {
          candidateEdges.set(k, e);
          insertedEdges.push(e);
        }
      }

      const oldDownstreamToDetach: string[] = [];
      if (spec.rewireDownstreamThroughNodeId) {
        const mergeId = spec.rewireDownstreamThroughNodeId;
        for (const existingTarget of outgoing.get(originNodeId) ?? []) {
          const targetSlot = nodes.get(existingTarget);
          if (targetSlot && targetSlot.status === "pending" && !specIds.has(existingTarget)) {
            oldDownstreamToDetach.push(existingTarget);
            candidateEdges.delete(dagEdgeKey(originNodeId, existingTarget));
            const rewired: StudioDagEdge = {
              from: mergeId,
              to: existingTarget,
              dynamicOriginNodeId: originNodeId,
            };
            candidateEdges.set(dagEdgeKey(mergeId, existingTarget), rewired);
            rewiredEdges.push(rewired);
          }
        }
      }

      const check = verifyAcyclicTopologicalOrder(
        candidateNodeIds,
        Array.from(candidateEdges.values()),
      );
      if (!check.ok) {
        throw new StudioSwarmWorkflowError(
          "CYCLE_DETECTED",
          `Subgraph "${spec.subgraphId}" cycle: ${check.cyclePath.join(" -> ")}`,
          originNodeId,
        );
      }

      for (const n of spec.nodes) {
        nodes.set(n.id, {
          def: n,
          spawnedBy: originNodeId,
          status: "pending",
          attempts: 0,
          durationMs: 0,
          finalVerdict: null,
          committedBranchId: null,
        });
        incoming.set(n.id, new Set());
        outgoing.set(n.id, new Set());
        inDegree.set(n.id, 0);
      }

      for (const target of oldDownstreamToDetach) {
        edges.delete(dagEdgeKey(originNodeId, target));
        outgoing.get(originNodeId)?.delete(target);
        incoming.get(target)?.delete(originNodeId);
        if (nodes.get(originNodeId)?.status !== "completed") {
          inDegree.set(target, Math.max(0, (inDegree.get(target) ?? 1) - 1));
        }
      }

      for (const e of [...insertedEdges, ...rewiredEdges]) {
        addEdgeInternal(e);
      }

      dynamicSubgraphsInjected += 1;
      dynamicNodesInjected += spec.nodes.length;

      return {
        subgraphId: spec.subgraphId,
        originNodeId,
        insertedNodeIds: spec.nodes.map((n) => n.id),
        insertedEdges,
        rewiredEdges,
        topologicalOrder: check.order,
      };
    };

    let fatalError: StudioSwarmWorkflowError | null = null;
    const inflight = new Set<Promise<void>>();

    const runSingleNode = async (slot: InternalSlot<TState>): Promise<void> => {
      const { def } = slot;
      const nodeStart = nowPerfMs();
      const timeoutMs = def.timeoutMs ?? sla.nodeTimeoutMs;
      const gate = def.adversarialGate;
      const maxAttempts = gate ? 1 + Math.max(0, gate.maxRepairRounds) : 1;
      let priorDefects: readonly AdversarialDefectFinding[] = [];

      const depOutputs = new Map<string, unknown>();
      for (const depId of incoming.get(def.id) ?? []) {
        depOutputs.set(depId, outputs.get(depId));
      }

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        slot.attempts = attempt;
        const branch = cow.fork(def.id, attempt);
        activeBranches.add(branch);

        try {
          const candidateOutput = await runWithTimeoutAndAbort(
            (sig) =>
              def.execute({
                workflowId: input.workflowId,
                nodeId: def.id,
                roleLane: def.roleLane,
                attempt,
                repairFeedback: priorDefects,
                dependencyOutputs: depOutputs,
                cowBranch: branch,
                effectiveTimeoutMs: timeoutMs,
                signal: sig,
                spawnSubgraph: (spec) => injectDynamicSubgraph(def.id, spec),
              }),
            masterAbort.signal,
            timeoutMs,
            "NODE_TIMEOUT_EXCEEDED",
            def.id,
          );

          if (gate) {
            adversarialEvaluationsRun += 1;
            const verdict = await runWithTimeoutAndAbort(
              (sig) =>
                gate.evaluate({
                  targetNodeId: def.id,
                  evaluatorId: gate.evaluatorId,
                  evaluatorRoleLane: "adversarial-evaluator",
                  round: attempt,
                  maxRepairRounds: gate.maxRepairRounds,
                  passThreshold: gate.passThreshold,
                  candidateOutput,
                  candidateBranch: branch,
                  priorDefects,
                  signal: sig,
                }),
              masterAbort.signal,
              gate.evaluatorTimeoutMs ?? timeoutMs,
              "EVALUATOR_TIMEOUT_EXCEEDED",
              def.id,
            );

            slot.finalVerdict = verdict;
            const passed =
              verdict.decision === "approve" && verdict.score >= gate.passThreshold;

            if (!passed) {
              activeBranches.delete(branch);
              cow.discard(branch, `adversarial-reject-round-${attempt}-score-${verdict.score}`);
              cowBranchesDiscarded += 1;

              if (attempt < maxAttempts) {
                adversarialRepairsExecuted += 1;
                priorDefects = verdict.defects;
                continue;
              }
              throw new StudioSwarmWorkflowError(
                "ADVERSARIAL_GATE_EXHAUSTED",
                `Node "${def.id}" rejected after ${attempt} attempt(s) (score ${verdict.score} < ${gate.passThreshold}).`,
                def.id,
              );
            }
          }

          activeBranches.delete(branch);
          const committed = cow.commit(branch);
          cowBranchesCommitted += 1;
          slot.committedBranchId = committed.branchId;
          slot.status = "completed";
          slot.durationMs = nowPerfMs() - nodeStart;
          cumulativeNodeWorkMs += slot.durationMs;
          outputs.set(def.id, candidateOutput);
          completedOrder.push(def.id);

          for (const childId of outgoing.get(def.id) ?? []) {
            inDegree.set(childId, Math.max(0, (inDegree.get(childId) ?? 1) - 1));
          }
          return;
        } catch (err) {
          if (activeBranches.has(branch)) {
            activeBranches.delete(branch);
            cow.discard(branch, err instanceof Error ? err.message : "execution-error");
            cowBranchesDiscarded += 1;
          }
          const wrapped =
            err instanceof StudioSwarmWorkflowError
              ? err
              : new StudioSwarmWorkflowError(
                  "NODE_EXECUTION_FAILED",
                  err instanceof Error ? err.message : String(err),
                  def.id,
                );
          slot.status = wrapped.code === "WORKFLOW_ABORTED" ? "cancelled" : "failed";
          slot.errorCode = wrapped.code;
          slot.errorMessage = wrapped.message;
          slot.durationMs = nowPerfMs() - nodeStart;
          if (!fatalError) {
            fatalError = wrapped;
            masterAbort.abort(wrapped);
          }
          return;
        }
      }
    };

    try {
      while (!fatalError && !masterAbort.signal.aborted) {
        const readySlots: InternalSlot<TState>[] = [];
        for (const [id, slot] of nodes.entries()) {
          if (slot.status === "pending" && (inDegree.get(id) ?? 0) === 0) {
            readySlots.push(slot);
          }
        }

        while (readySlots.length > 0 && inflight.size < sla.maxConcurrency) {
          const nextSlot = readySlots.shift()!;
          nextSlot.status = "running";
          const task = runSingleNode(nextSlot).finally(() => {
            inflight.delete(task);
          });
          inflight.add(task);
          if (inflight.size > peakConcurrency) {
            peakConcurrency = inflight.size;
          }
        }

        if (inflight.size === 0) {
          break;
        }
        await Promise.race(inflight);
      }

      if (inflight.size > 0) {
        await Promise.allSettled(inflight);
      }
    } finally {
      clearTimeout(deadlineTimer);
      input.signal?.removeEventListener("abort", onExternalAbort);
      for (const leftover of activeBranches) {
        cow.discard(leftover, "workflow-terminated");
        cowBranchesDiscarded += 1;
      }
      activeBranches.clear();
    }

    if (masterAbort.signal.aborted || fatalError) {
      for (const slot of nodes.values()) {
        if (slot.status === "pending" || slot.status === "running") {
          slot.status = "cancelled";
        }
      }
      const err =
        fatalError ??
        (masterAbort.signal.reason instanceof StudioSwarmWorkflowError
          ? masterAbort.signal.reason
          : new StudioSwarmWorkflowError("WORKFLOW_ABORTED", "Workflow aborted"));
      const finalStatus = err.code === "WORKFLOW_ABORTED" ? "aborted" : "failed";
      return this.buildResult(
        input.workflowId,
        finalStatus,
        cow,
        completedOrder,
        outputs,
        nodes,
        nowPerfMs() - startedAt,
        cumulativeNodeWorkMs,
        peakConcurrency,
        dynamicSubgraphsInjected,
        dynamicNodesInjected,
        adversarialEvaluationsRun,
        adversarialRepairsExecuted,
        cowBranchesCommitted,
        cowBranchesDiscarded,
        {
          code: err.code,
          message: err.message,
          ...(err.nodeId ? { nodeId: err.nodeId } : {}),
        },
      );
    }

    return this.buildResult(
      input.workflowId,
      "completed",
      cow,
      completedOrder,
      outputs,
      nodes,
      nowPerfMs() - startedAt,
      cumulativeNodeWorkMs,
      peakConcurrency,
      dynamicSubgraphsInjected,
      dynamicNodesInjected,
      adversarialEvaluationsRun,
      adversarialRepairsExecuted,
      cowBranchesCommitted,
      cowBranchesDiscarded,
    );
  }

  private buildResult(
    workflowId: string,
    status: "completed" | "failed" | "aborted",
    cow: MainlineCowStore<TState>,
    completedOrder: readonly string[],
    outputs: ReadonlyMap<string, unknown>,
    nodes: ReadonlyMap<string, InternalSlot<TState>>,
    totalDurationMs: number,
    cumulativeNodeWorkMs: number,
    peakConcurrency: number,
    dynamicSubgraphsInjected: number,
    dynamicNodesInjected: number,
    adversarialEvaluationsRun: number,
    adversarialRepairsExecuted: number,
    cowBranchesCommitted: number,
    cowBranchesDiscarded: number,
    failure?: {
      readonly code: StudioSwarmErrorCode;
      readonly message: string;
      readonly nodeId?: string;
    },
  ): StudioSwarmExecutionResult<TState> {
    const nodeRecords = new Map<string, StudioDagNodeRunRecord>();
    for (const [id, slot] of nodes.entries()) {
      nodeRecords.set(id, {
        nodeId: id,
        label: slot.def.label,
        roleLane: slot.def.roleLane,
        status: slot.status,
        attempts: slot.attempts,
        durationMs: Number(slot.durationMs.toFixed(2)),
        dynamicallySpawnedBy: slot.spawnedBy,
        finalVerdict: slot.finalVerdict,
        committedBranchId: slot.committedBranchId,
        ...(slot.errorCode ? { errorCode: slot.errorCode } : {}),
        ...(slot.errorMessage ? { errorMessage: slot.errorMessage } : {}),
      });
    }

    const safeTotal = Math.max(0.01, totalDurationMs);
    return {
      workflowId,
      status,
      finalState: cow.snapshot(),
      finalRevision: cow.revision,
      topologicalExecutionOrder: [...completedOrder],
      nodeOutputs: new Map(outputs),
      nodeRecords,
      branchAuditLedger: [...cow.ledger],
      metrics: {
        totalDurationMs: Number(totalDurationMs.toFixed(2)),
        cumulativeNodeWorkMs: Number(cumulativeNodeWorkMs.toFixed(2)),
        parallelSpeedupRatio: Number((cumulativeNodeWorkMs / safeTotal).toFixed(2)),
        peakConcurrency,
        totalNodesRegistered: nodes.size,
        completedNodeCount: completedOrder.length,
        dynamicSubgraphsInjected,
        dynamicNodesInjected,
        adversarialEvaluationsRun,
        adversarialRepairsExecuted,
        cowBranchesCommitted,
        cowBranchesDiscarded,
      },
      ...(failure ? { failure } : {}),
    };
  }
}
