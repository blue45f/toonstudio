/**
 * 모션 웹툰 독자 참여형 분기 플롯 플래너 & DAG 무결성 검증기 (순수 모듈).
 *
 * 클리프행어 컷에 2~3개의 독자 선택지를 붙이고, 순환(Cycle)·고아 노드(Orphan)·
 * 끊긴 링크·막다른 길(Dead End)을 정적 DAG 탐색으로 검증한다.
 */

import type { MotionEpisode, MotionSceneMood } from "./motion-webtoon-model";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type BranchNodeKind = "cliffhanger" | "scene" | "ending";

export interface BranchChoiceOption {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly targetNodeId: string;
  readonly moodTag: MotionSceneMood;
}

export interface BranchPlotNode {
  readonly id: string;
  readonly kind: BranchNodeKind;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly cutId: string | null;
  readonly choices: readonly BranchChoiceOption[];
  readonly endingTagKo?: string;
  readonly endingTagEn?: string;
}

export interface BranchingPlotGraph {
  readonly episodeId: string;
  readonly rootNodeId: string;
  readonly cliffhangerNodeId: string;
  readonly nodes: readonly BranchPlotNode[];
}

export type BranchingGraphIssueCode =
  | "missing-root"
  | "duplicate-node"
  | "dangling-target"
  | "missing-cut"
  | "cycle"
  | "orphan-node"
  | "dead-end"
  | "no-reachable-ending"
  | "cliffhanger-choice-count"
  | "empty-choice-label";

export interface BranchingGraphIssue {
  readonly code: BranchingGraphIssueCode;
  readonly nodeId: string;
  readonly messageKo: string;
  readonly messageEn: string;
}

export interface BranchingGraphValidation {
  readonly valid: boolean;
  readonly hasCycle: boolean;
  readonly cyclePaths: readonly (readonly string[])[];
  readonly orphanNodeIds: readonly string[];
  readonly deadEndNodeIds: readonly string[];
  readonly danglingTargets: readonly {
    readonly fromNodeId: string;
    readonly choiceId: string;
    readonly targetNodeId: string;
  }[];
  readonly reachableNodeIds: readonly string[];
  readonly reachableEndingIds: readonly string[];
  readonly issues: readonly BranchingGraphIssue[];
}

/** 클리프행어 컷에 독자 선택지 3개와 고유 엔딩 3개를 연결한 기본 분기 플롯 DAG를 만든다. */
export function createDefaultBranchingPlot(episode: MotionEpisode): BranchingPlotGraph {
  const cliffCut = episode.cuts.at(-1) ?? null;
  return {
    episodeId: episode.id,
    rootNodeId: "node-cliffhanger",
    cliffhangerNodeId: "node-cliffhanger",
    nodes: [
      {
        id: "node-cliffhanger",
        kind: "cliffhanger",
        titleKo: cliffCut ? `${cliffCut.altKo || "마지막 컷"} · 갈림길` : "빗속 옥상 문 앞 · 갈림길",
        titleEn: cliffCut ? `${cliffCut.altEn || "Final Cut"} · Cliffhanger` : "Rainy Rooftop Door · Cliffhanger",
        summaryKo: "종소리가 울리고 문 너머 발소리가 멈췄다. 지금 독자가 주인공의 다음 행동을 고른다.",
        summaryEn: "The bell rings and footsteps stop behind the door. Readers pick the hero's next move.",
        cutId: cliffCut?.id ?? null,
        choices: [
          {
            id: "choice-truth",
            labelKo: "문을 열어 정면으로 마주한다",
            labelEn: "Open the door and face the truth",
            targetNodeId: "ending-truth",
            moodTag: "tension",
          },
          {
            id: "choice-escape",
            labelKo: "비상계단으로 빠져 단서를 지킨다",
            labelEn: "Slip down the stairwell to protect the clue",
            targetNodeId: "ending-escape",
            moodTag: "mystery",
          },
          {
            id: "choice-alliance",
            labelKo: "문 너머 인물에게 신호를 보낸다",
            labelEn: "Signal the figure waiting behind the door",
            targetNodeId: "ending-alliance",
            moodTag: "romance",
          },
        ],
      },
      {
        id: "ending-truth",
        kind: "ending",
        titleKo: "정면 돌파 · 숨겨진 진실 공개",
        titleEn: "Direct Confrontation · Hidden Truth",
        summaryKo: "문을 열자 사라졌던 동료가 결정적 기록을 내밀며 다음 화의 판을 뒤집는다.",
        summaryEn: "Opening the door reveals a missing ally holding the decisive record for next episode.",
        cutId: null,
        choices: [],
        endingTagKo: "진엔딩 루트",
        endingTagEn: "True Route",
      },
      {
        id: "ending-escape",
        kind: "ending",
        titleKo: "빗속 탈출 · 비밀 단서 확보",
        titleEn: "Rain Escape · Secret Clue Kept",
        summaryKo: "추적을 따돌린 주인공은 빗속에서 봉인된 열쇠를 발견하고 역전의 발판을 만든다.",
        summaryEn: "Evading pursuit in the rain, the hero secures a sealed key for a comeback.",
        cutId: null,
        choices: [],
        endingTagKo: "서스펜스 엔딩",
        endingTagEn: "Suspense Route",
      },
      {
        id: "ending-alliance",
        kind: "ending",
        titleKo: "뜻밖의 동맹 · 새로운 파트너십",
        titleEn: "Unexpected Alliance · New Bond",
        summaryKo: "신호에 응답한 라이벌이 손을 내밀며 둘만의 은밀한 공조가 시작된다.",
        summaryEn: "Answering the signal, a former rival extends a hand to begin a secret alliance.",
        cutId: null,
        choices: [],
        endingTagKo: "히든 엔딩",
        endingTagEn: "Hidden Route",
      },
    ],
  };
}

/** 분기 플롯 그래프의 순환(Cycle), 고아 노드(Orphan), 끊긴 링크, 막다른 길(Dead End)을 검증한다. */
export function validateBranchingPlotGraph(
  graph: BranchingPlotGraph,
  options?: { readonly validCutIds?: readonly string[] },
): BranchingGraphValidation {
  const issues: BranchingGraphIssue[] = [];
  const nodeMap = new Map<string, BranchPlotNode>();
  const validCutSet = options?.validCutIds ? new Set(options.validCutIds) : null;

  for (const node of graph.nodes) {
    if (nodeMap.has(node.id)) {
      issues.push({
        code: "duplicate-node",
        nodeId: node.id,
        messageKo: `중복된 분기 노드 ID(${node.id})가 있어요.`,
        messageEn: `Duplicate branch node ID (${node.id}).`,
      });
    } else {
      nodeMap.set(node.id, node);
    }
    if (validCutSet && node.cutId !== null && !validCutSet.has(node.cutId)) {
      issues.push({
        code: "missing-cut",
        nodeId: node.id,
        messageKo: `이번 회차에서 ‘${node.titleKo}’ 분기에 연결한 컷을 찾을 수 없어요. (컷 ID ${node.cutId})`,
        messageEn: `Branch node '${node.titleEn}' references missing cut (${node.cutId}).`,
      });
    }
  }

  const rootExists = nodeMap.has(graph.rootNodeId);
  if (!rootExists) {
    issues.push({
      code: "missing-root",
      nodeId: graph.rootNodeId,
      messageKo: "시작 분기 노드를 찾을 수 없어요.",
      messageEn: "Root branch node is missing.",
    });
  }

  const danglingTargets: { readonly fromNodeId: string; readonly choiceId: string; readonly targetNodeId: string }[] = [];
  for (const node of graph.nodes) {
    if (node.id === graph.cliffhangerNodeId && (node.choices.length < 2 || node.choices.length > 3)) {
      issues.push({
        code: "cliffhanger-choice-count",
        nodeId: node.id,
        messageKo: "클리프행어 선택지는 2~3개 사이로 유지해 주세요.",
        messageEn: "Keep between 2 and 3 reader choices on the cliffhanger cut.",
      });
    }
    for (const choice of node.choices) {
      if (!choice.labelKo.trim() && !choice.labelEn.trim()) {
        issues.push({
          code: "empty-choice-label",
          nodeId: node.id,
          messageKo: `선택지(${choice.id})의 문구가 비어 있어요.`,
          messageEn: `Choice (${choice.id}) has an empty label.`,
        });
      }
      if (!nodeMap.has(choice.targetNodeId)) {
        danglingTargets.push({ fromNodeId: node.id, choiceId: choice.id, targetNodeId: choice.targetNodeId });
        issues.push({
          code: "dangling-target",
          nodeId: node.id,
          messageKo: resolveJosa`선택지 '${choice.labelKo || choice.id}'이(가) 없는 노드(${choice.targetNodeId})를 가리켜요.`,
          messageEn: `Choice '${choice.labelEn || choice.id}' points to missing node (${choice.targetNodeId}).`,
        });
      }
    }
  }

  const reachable = new Set<string>();
  if (rootExists) {
    const queue = [graph.rootNodeId];
    reachable.add(graph.rootNodeId);
    while (queue.length > 0) {
      const current = nodeMap.get(queue.shift()!);
      if (!current) continue;
      for (const choice of current.choices) {
        if (nodeMap.has(choice.targetNodeId) && !reachable.has(choice.targetNodeId)) {
          reachable.add(choice.targetNodeId);
          queue.push(choice.targetNodeId);
        }
      }
    }
  }

  const orphanNodeIds: string[] = [];
  for (const node of graph.nodes) {
    if (!reachable.has(node.id)) {
      orphanNodeIds.push(node.id);
      issues.push({
        code: "orphan-node",
        nodeId: node.id,
        messageKo: `'${node.titleKo}' 노드에 도달할 수 있는 선택 경로가 없어요.`,
        messageEn: `Node '${node.titleEn}' is unreachable from the cliffhanger root.`,
      });
    }
  }

  const visitState = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cyclePaths: string[][] = [];
  const recordedCycles = new Set<string>();
  const dfs = (nodeId: string): void => {
    visitState.set(nodeId, 1);
    stack.push(nodeId);
    const node = nodeMap.get(nodeId);
    if (node) {
      for (const choice of node.choices) {
        const nextId = choice.targetNodeId;
        if (!nodeMap.has(nextId)) continue;
        const state = visitState.get(nextId) ?? 0;
        if (state === 1) {
          const cycle = [...stack.slice(stack.indexOf(nextId)), nextId];
          const key = cycle.join("->");
          if (!recordedCycles.has(key)) {
            recordedCycles.add(key);
            cyclePaths.push(cycle);
            issues.push({
              code: "cycle",
              nodeId: nextId,
              messageKo: `순환 경로가 감지되었어요: ${cycle.join(" → ")}`,
              messageEn: `Cycle detected: ${cycle.join(" -> ")}`,
            });
          }
        } else if (state === 0) {
          dfs(nextId);
        }
      }
    }
    stack.pop();
    visitState.set(nodeId, 2);
  };
  for (const node of graph.nodes) {
    if ((visitState.get(node.id) ?? 0) === 0) dfs(node.id);
  }

  const deadEndNodeIds: string[] = [];
  const reachableEndingIds: string[] = [];
  for (const nodeId of reachable) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;
    if (node.kind === "ending") {
      reachableEndingIds.push(node.id);
    } else if (node.choices.length === 0) {
      deadEndNodeIds.push(node.id);
      issues.push({
        code: "dead-end",
        nodeId: node.id,
        messageKo: `'${node.titleKo}' 노드에 다음 선택지가 없어 독자가 멈추게 돼요.`,
        messageEn: `Node '${node.titleEn}' has no outgoing choice and ends abruptly.`,
      });
    }
  }

  if (rootExists && reachableEndingIds.length === 0) {
    issues.push({
      code: "no-reachable-ending",
      nodeId: graph.rootNodeId,
      messageKo: "도달할 수 있는 엔딩 노드가 하나도 없어요.",
      messageEn: "No ending node is reachable from the cliffhanger.",
    });
  }

  return {
    valid: issues.length === 0,
    hasCycle: cyclePaths.length > 0,
    cyclePaths,
    orphanNodeIds,
    deadEndNodeIds,
    danglingTargets,
    reachableNodeIds: [...reachable],
    reachableEndingIds,
    issues,
  };
}

/** 클리프행어 노드에 새 선택지와 전용 엔딩 노드를 추가한다 (최대 3개, 고유 ID 보장). */
export function addCliffhangerChoice(
  graph: BranchingPlotGraph,
  input?: { readonly labelKo?: string; readonly labelEn?: string; readonly moodTag?: MotionSceneMood },
): BranchingPlotGraph {
  const cliffNode = graph.nodes.find((node) => node.id === graph.cliffhangerNodeId);
  if (!cliffNode || cliffNode.choices.length >= 3) return graph;
  const existingNodeIds = new Set(graph.nodes.map((node) => node.id));
  const existingChoiceIds = new Set(cliffNode.choices.map((choice) => choice.id));
  let slot = cliffNode.choices.length + 1;
  while (existingChoiceIds.has(`choice-route-${slot}`) || existingNodeIds.has(`ending-route-${slot}`)) {
    slot += 1;
  }
  const choiceId = `choice-route-${slot}`;
  const endingId = `ending-route-${slot}`;
  return {
    ...graph,
    nodes: [
      ...graph.nodes.map((node) =>
        node.id === graph.cliffhangerNodeId
          ? {
              ...node,
              choices: [
                ...node.choices,
                {
                  id: choiceId,
                  labelKo: input?.labelKo ?? `새로운 선택 ${slot}`,
                  labelEn: input?.labelEn ?? `New choice ${slot}`,
                  targetNodeId: endingId,
                  moodTag: input?.moodTag ?? "mystery",
                },
              ],
            }
          : node,
      ),
      {
        id: endingId,
        kind: "ending",
        titleKo: `루트 ${slot} · 새 분기 엔딩`,
        titleEn: `Route ${slot} · New Branch Ending`,
        summaryKo: "독자의 선택이 불러온 새로운 결말이 다음 화 예고로 이어진다.",
        summaryEn: "The reader's choice unlocks a fresh outcome leading into the next episode.",
        cutId: null,
        choices: [],
        endingTagKo: `분기 엔딩 ${slot}`,
        endingTagEn: `Route Ending ${slot}`,
      },
    ],
  };
}

/** 클리프행어 선택지를 삭제하고 미참조 엔딩 노드를 함께 정리한다 (최소 2개 유지). */
export function removeCliffhangerChoice(graph: BranchingPlotGraph, choiceId: string): BranchingPlotGraph {
  const cliffNode = graph.nodes.find((node) => node.id === graph.cliffhangerNodeId);
  if (!cliffNode || cliffNode.choices.length <= 2) return graph;
  const removed = cliffNode.choices.find((choice) => choice.id === choiceId);
  if (!removed) return graph;
  const updatedNodes = graph.nodes.map((node) =>
    node.id === graph.cliffhangerNodeId
      ? { ...node, choices: node.choices.filter((choice) => choice.id !== choiceId) }
      : node,
  );
  const referencedTargets = new Set(updatedNodes.flatMap((node) => node.choices.map((choice) => choice.targetNodeId)));
  return {
    ...graph,
    nodes: updatedNodes.filter(
      (node) => node.id !== removed.targetNodeId || node.kind !== "ending" || referencedTargets.has(node.id),
    ),
  };
}

/** 선택지 문구·대상 노드·무드 태그를 불변 업데이트한다. */
export function updateCliffhangerChoice(
  graph: BranchingPlotGraph,
  choiceId: string,
  patch: Partial<Pick<BranchChoiceOption, "labelKo" | "labelEn" | "targetNodeId" | "moodTag">>,
): BranchingPlotGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === graph.cliffhangerNodeId
        ? { ...node, choices: node.choices.map((c) => (c.id === choiceId ? { ...c, ...patch } : c)) }
        : node,
    ),
  };
}

/** 클리프행어 컷 ID를 현재 회차 컷과 연결한다. */
export function bindCliffhangerCut(graph: BranchingPlotGraph, cutId: string | null): BranchingPlotGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => (node.id === graph.cliffhangerNodeId ? { ...node, cutId } : node)),
  };
}
