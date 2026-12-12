#!/usr/bin/env node
/**
 * Verification suite for Layer D: `@toonstudio/studio-swarm-workflow`
 * (`StudioDynamicSwarmOrchestrator`).
 */

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

import {
  StudioDynamicSwarmOrchestrator,
  StudioSwarmWorkflowError,
} from "../packages/studio-swarm-workflow/src/studio-dynamic-swarm-orchestrator.ts";

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function main() {
  const t0 = performance.now();
  const orchestrator = new StudioDynamicSwarmOrchestrator();

  const fanOutIds = [
    "story-outline",
    "character-pose",
    "bg3d-camera",
    "lighting-sh27",
    "balloon-ocr",
    "rights-preflight",
  ];
  const res1 = await orchestrator.execute({
    workflowId: "wf-parallel-fanout",
    initialState: { mergedCount: 0 },
    slaBudget: { maxConcurrency: 8 },
    nodes: [
      ...fanOutIds.map((id) => ({
        id,
        label: id,
        roleLane: "drawing-wasm-kernel",
        async execute({ cowBranch, signal }) {
          await sleepAbortable(45, signal);
          cowBranch.writeValue(`done:${id}`, true);
          return id;
        },
      })),
      {
        id: "fanin-commit",
        label: "Fan-In Commit",
        roleLane: "crdt-committer",
        dependencies: fanOutIds,
        execute({ dependencyOutputs, cowBranch }) {
          cowBranch.write("mergedCount", dependencyOutputs.size);
          return dependencyOutputs.size;
        },
      },
    ],
  });

  assert.equal(res1.status, "completed");
  assert.equal(res1.finalState.mergedCount, 6);
  assert.equal(res1.metrics.peakConcurrency, 6);
  assert.ok(
    res1.metrics.parallelSpeedupRatio >= 2.5,
    `Expected >= 2.5x parallel speedup, observed ${res1.metrics.parallelSpeedupRatio}x`,
  );

  let cycleBlockedCode = null;
  const res2 = await orchestrator.execute({
    workflowId: "wf-dynamic-4cut-expansion",
    initialState: { renderedCuts: [] },
    nodes: [
      {
        id: "episode-branch-planner",
        label: "Episode Branch Planner",
        roleLane: "story-planner",
        execute({ spawnSubgraph }) {
          assert.throws(
            () =>
              spawnSubgraph({
                subgraphId: "malformed-cyclic-cut-loop",
                reason: "adversarial cycle test",
                nodes: [
                  {
                    id: "cyclic-cut-a",
                    label: "Cyclic A",
                    roleLane: "drawing-wasm-kernel",
                    dependencies: ["cyclic-cut-b"],
                    execute: () => "a",
                  },
                  {
                    id: "cyclic-cut-b",
                    label: "Cyclic B",
                    roleLane: "drawing-wasm-kernel",
                    dependencies: ["cyclic-cut-a"],
                    execute: () => "b",
                  },
                ],
              }),
            (err) => {
              assert.ok(err instanceof StudioSwarmWorkflowError);
              assert.equal(err.code, "CYCLE_DETECTED");
              cycleBlockedCode = err.code;
              return true;
            },
          );

          const cutIds = ["cut-01-render", "cut-02-render", "cut-03-render", "cut-04-render"];
          spawnSubgraph({
            subgraphId: "dynamic-4cut-render-pack",
            reason: "4-cut climax storyboard expansion",
            rewireDownstreamThroughNodeId: "cuts-fanin-compositor",
            nodes: [
              ...cutIds.map((cid) => ({
                id: cid,
                label: cid,
                roleLane: "drawing-wasm-kernel",
                async execute({ signal }) {
                  await sleepAbortable(20, signal);
                  return cid;
                },
              })),
              {
                id: "cuts-fanin-compositor",
                label: "4-Cut Fan-In Compositor",
                roleLane: "crdt-committer",
                dependencies: cutIds,
                execute({ dependencyOutputs, cowBranch }) {
                  const ordered = Array.from(dependencyOutputs.keys()).sort();
                  cowBranch.write("renderedCuts", ordered);
                  return ordered;
                },
              },
            ],
          });
          return "planned-4-cuts";
        },
      },
      {
        id: "rights-bom-clearance",
        label: "Rights BOM Clearance",
        roleLane: "rights-auditor",
        dependencies: ["episode-branch-planner"],
        execute({ cowBranch }) {
          const cuts = cowBranch.read("renderedCuts") ?? [];
          assert.equal(cuts.length, 4);
          return "cleared";
        },
      },
    ],
  });

  assert.equal(cycleBlockedCode, "CYCLE_DETECTED");
  assert.equal(res2.status, "completed");
  assert.equal(res2.metrics.dynamicNodesInjected, 5);
  assert.equal(res2.metrics.completedNodeCount, 7);
  assert.deepEqual(res2.finalState.renderedCuts, [
    "cut-01-render",
    "cut-02-render",
    "cut-03-render",
    "cut-04-render",
  ]);

  const roundScores = [];
  const res3 = await orchestrator.execute({
    workflowId: "wf-adversarial-cow-repair",
    initialState: { approvedLineart: null, poisonedRejectedArtifact: null },
    nodes: [
      {
        id: "npu-lineart-generator",
        label: "NPU Lineart Generator",
        roleLane: "drawing-wasm-kernel",
        adversarialGate: {
          evaluatorId: "ink-gap-redteam-critic",
          maxRepairRounds: 2,
          passThreshold: 90,
          evaluate({ candidateOutput, round }) {
            const score = candidateOutput.gapPixels === 0 ? 97 : 42;
            roundScores.push(score);
            if (score < 90) {
              return {
                decision: "reject",
                score,
                defects: [
                  {
                    code: "INK_CONTOUR_GAP",
                    severity: "critical",
                    summary: `Round ${round} left ${candidateOutput.gapPixels}px contour gap`,
                    remediationHint: "Apply SDF gap-close radius 3px",
                  },
                ],
              };
            }
            return { decision: "approve", score, defects: [] };
          },
        },
        execute({ attempt, repairFeedback, cowBranch }) {
          if (attempt === 1) {
            cowBranch.write("poisonedRejectedArtifact", "MUST_NEVER_REACH_MAINLINE");
            return { gapPixels: 5 };
          }
          assert.equal(repairFeedback[0]?.code, "INK_CONTOUR_GAP");
          cowBranch.write("approvedLineart", "sdf-closed-clean-ink-cut");
          return { gapPixels: 0 };
        },
      },
    ],
  });

  assert.equal(res3.status, "completed");
  assert.deepEqual(roundScores, [42, 97]);
  assert.equal(res3.finalState.poisonedRejectedArtifact, null);
  assert.equal(res3.finalState.approvedLineart, "sdf-closed-clean-ink-cut");
  assert.equal(res3.metrics.cowBranchesDiscarded, 1);
  assert.equal(res3.metrics.cowBranchesCommitted, 1);

  const abortCtrl = new AbortController();
  setTimeout(() => abortCtrl.abort("user-cancelled-render"), 18);

  const resAbort = await orchestrator.execute({
    workflowId: "wf-abort-propagation",
    initialState: { leaked: false },
    signal: abortCtrl.signal,
    nodes: [
      {
        id: "long-worker-1",
        label: "Long Worker 1",
        roleLane: "bg3d-architect",
        async execute({ cowBranch, signal }) {
          cowBranch.write("leaked", true);
          await sleepAbortable(250, signal);
          return "done";
        },
      },
      {
        id: "long-worker-2",
        label: "Long Worker 2",
        roleLane: "drawing-wasm-kernel",
        async execute({ signal }) {
          await sleepAbortable(250, signal);
          return "done";
        },
      },
    ],
  });
  assert.equal(resAbort.status, "aborted");
  assert.equal(resAbort.finalState.leaked, false);
  assert.equal(resAbort.finalRevision, 0);

  const resTimeout = await orchestrator.execute({
    workflowId: "wf-timeout-circuit-breaker",
    initialState: {},
    nodes: [
      {
        id: "hung-shader-compile",
        label: "Hung Shader Compile",
        roleLane: "bg3d-architect",
        timeoutMs: 35,
        async execute({ signal }) {
          await sleepAbortable(300, signal);
          return "never";
        },
      },
    ],
  });
  assert.equal(resTimeout.status, "failed");
  assert.equal(resTimeout.failure?.code, "NODE_TIMEOUT_EXCEEDED");

  console.log(
    JSON.stringify({
      suite: "verify-studio-dynamic-swarm-workflow",
      status: "passed",
      parallelSpeedupRatio: res1.metrics.parallelSpeedupRatio,
      peakConcurrency: res1.metrics.peakConcurrency,
      cycleBlockedCode,
      dynamicNodesInjected: res2.metrics.dynamicNodesInjected,
      adversarialRoundScores: roundScores,
      poisonArtifactLeaked: res3.finalState.poisonedRejectedArtifact !== null,
      abortStatus: resAbort.status,
      circuitBreakerCode: resTimeout.failure?.code,
      totalSuiteMs: Number((performance.now() - t0).toFixed(2)),
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
