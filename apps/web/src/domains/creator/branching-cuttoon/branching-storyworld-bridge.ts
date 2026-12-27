import type { BranchingNarrativeGraph } from "@toonstudio/contracts";

import type {
  StoryworldBranchCandidate,
  StoryworldFactDefinition,
  StoryworldParetoCandidate,
  StoryworldProject,
  StoryworldScene,
} from "../storyworld/studio-storyworld-causality";
import {
  rankStoryworldParetoFrontier,
  simulateStoryworldCounterfactual,
} from "../storyworld/studio-storyworld-counterfactual";
import { fromCuttoonGraph } from "./branching-narrative-adapter";
import type { BranchingCuttoonGraph } from "./model";

export interface BranchingCounterfactualSummary {
  readonly targetNodeId: string;
  readonly scoreDelta: number;
  readonly addedIssueIds: readonly string[];
  readonly resolvedIssueIds: readonly string[];
  readonly impactedSceneIds: readonly string[];
  readonly baselineScore: number;
  readonly branchScore: number;
}

export interface BranchingRouteFrontierItem {
  readonly id: string;
  readonly label: string;
  readonly frontier: boolean;
  readonly overallScore: number;
  readonly dominatedByIds: readonly string[];
  readonly dominatesIds: readonly string[];
}

function normalizeGraph(
  input: BranchingCuttoonGraph | BranchingNarrativeGraph,
): BranchingNarrativeGraph {
  return "episodeId" in input || input.nodes.some((n) => "role" in n || "hotspots" in n)
    ? (input as BranchingNarrativeGraph)
    : fromCuttoonGraph(input as BranchingCuttoonGraph);
}

function bfsDistances(graph: BranchingNarrativeGraph): Map<string, number> {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const dist = new Map<string, number>();
  if (!byId.has(graph.startNodeId)) return dist;
  dist.set(graph.startNodeId, 0);
  const queue = [graph.startNodeId];
  for (let head = 0; head < queue.length; head += 1) {
    const currId = queue[head]!;
    const curr = byId.get(currId);
    if (!curr || curr.kind === "ending") continue;
    for (const choice of curr.choices) {
      if (!byId.has(choice.targetNodeId) || dist.has(choice.targetNodeId)) continue;
      dist.set(choice.targetNodeId, (dist.get(currId) ?? 0) + 1);
      queue.push(choice.targetNodeId);
    }
  }
  return dist;
}

/**
 * Projects a branching narrative graph into a virtual StoryworldProject so
 * counterfactual and Pareto analyses reuse the existing causality engine without
 * modifying studio-storyworld-causality.ts.
 */
export function projectBranchingToStoryworld(
  input: BranchingCuttoonGraph | BranchingNarrativeGraph,
): StoryworldProject {
  const graph = normalizeGraph(input);
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const dist = bfsDistances(graph);
  const incoming = new Map<string, Set<string>>();

  for (const node of graph.nodes) {
    if (node.kind === "ending") continue;
    const fromDist = dist.get(node.id);
    for (const choice of node.choices) {
      if (!nodeIds.has(choice.targetNodeId) || choice.targetNodeId === node.id) continue;
      const toDist = dist.get(choice.targetNodeId);
      // Skip backward edges when projecting dependencies so causality stays acyclic.
      if (fromDist !== undefined && toDist !== undefined && toDist <= fromDist) continue;
      const deps = incoming.get(choice.targetNodeId) ?? new Set<string>();
      deps.add(node.id);
      incoming.set(choice.targetNodeId, deps);
    }
  }

  const orderedNodes = [...graph.nodes].sort((a, b) => {
    const da = dist.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const db = dist.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return da - db || a.id.localeCompare(b.id);
  });

  const facts: StoryworldFactDefinition[] = [
    {
      id: "route_reached",
      label: "route_reached",
      subjectId: "story",
      key: "route_reached",
      initialValue: false,
    },
  ];

  const scenes: StoryworldScene[] = orderedNodes.map((node, index) => {
    const order = index + 1;
    const deps = [...(incoming.get(node.id) ?? [])].sort();
    const isStart = node.id === graph.startNodeId;
    const isEnding = node.kind === "ending";
    const setupIds = isStart ? ["story-arc"] : [];
    const payoffIds = isEnding ? ["story-arc"] : [];
    return {
      id: node.id,
      title: node.title || node.id,
      order,
      timeIndex: dist.get(node.id) ?? order,
      dependsOnSceneIds: deps,
      ...(isStart
        ? { effects: [{ factId: "route_reached", op: "set" as const, value: true }] }
        : isEnding
          ? { preconditions: [{ factId: "route_reached", comparator: "equals" as const, value: true }] }
          : {}),
      ...(setupIds.length > 0 ? { setupIds } : {}),
      ...(payoffIds.length > 0 ? { payoffIds } : {}),
    };
  });

  return {
    schemaVersion: 2,
    id: `branching-${graph.startNodeId || "draft"}`,
    title: graph.title || "Branching Graph",
    characters: [],
    facts,
    scenes,
    setupContracts: [
      { id: "story-arc", label: "story-arc", requiredPayoffCount: 1 },
    ],
  };
}

/** Runs counterfactual impact analysis for disabling a target branching node. */
export function analyzeBranchingCounterfactual(
  input: BranchingCuttoonGraph | BranchingNarrativeGraph,
  targetNodeId: string,
): BranchingCounterfactualSummary {
  const project = projectBranchingToStoryworld(input);
  const sim = simulateStoryworldCounterfactual(project, {
    kind: "disable-scene",
    sceneId: targetNodeId,
  });
  return {
    targetNodeId,
    scoreDelta: sim.scoreDelta,
    addedIssueIds: sim.addedIssueIds,
    resolvedIssueIds: sim.resolvedIssueIds,
    impactedSceneIds: sim.impactedSceneIds,
    baselineScore: sim.baseline.overallScore,
    branchScore: sim.branch.overallScore,
  };
}

/** Evaluates outgoing choice branches with Pareto non-dominated ranking. */
export function rankBranchingRouteFrontier(
  input: BranchingCuttoonGraph | BranchingNarrativeGraph,
): readonly BranchingRouteFrontierItem[] {
  const graph = normalizeGraph(input);
  const project = projectBranchingToStoryworld(graph);
  const startNode = graph.nodes.find((node) => node.id === graph.startNodeId);
  if (!startNode || startNode.choices.length === 0) return [];

  const candidates: StoryworldBranchCandidate[] = [];
  const seenTargets = new Set<string>();
  for (const choice of startNode.choices) {
    if (!choice.targetNodeId || seenTargets.has(choice.targetNodeId)) continue;
    seenTargets.add(choice.targetNodeId);
    const sim = simulateStoryworldCounterfactual(project, {
      kind: "disable-scene",
      sceneId: choice.targetNodeId,
    });
    candidates.push({
      id: choice.id,
      label: choice.label || choice.targetNodeId,
      result: sim.branch,
    });
  }

  const ranked: readonly StoryworldParetoCandidate[] = rankStoryworldParetoFrontier(candidates);
  return ranked.map((entry) => ({
    id: entry.id,
    label: entry.label,
    frontier: entry.frontier,
    overallScore: entry.overallScore,
    dominatedByIds: entry.dominatedByIds,
    dominatesIds: entry.dominatesIds,
  }));
}
