/**
 * 마인드맵 분기 팬아웃 엔트로피 & 중반 방치된 막다른 떡밥 가지(Dropped Dead-End Leaf) 수렴 연결기(`.branch-balance.json`).
 *
 * - 선할당 `Int32Array(v * 2)` `[inDegree, outDegree]` 위에서
 *   결말 허브가 아닌 중반부에서 후속 연결 없이 끊어진 막다른 서브 가지(`droppedLeafNodeIds`)를 탐지하고,
 *   순환(Cycle)을 만들지 않고 후반 클라이맥스·결말 수렴 카드로 재연결한다.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";

export interface MindmapBranchBalanceReport {
  readonly droppedLeafNodeIds: readonly string[];
  readonly maxOutDegree: number;
  readonly fanOutEntropyBits: number;
  readonly branchClosureScore: number;
  readonly needsLeafReconnection: boolean;
  readonly summaryKo: string;
}

export function analyzeMindmapBranchEntropyAndDeadEnds(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): MindmapBranchBalanceReport {
  const v = nodes.length;
  if (v <= 2) {
    return {
      droppedLeafNodeIds: [],
      maxOutDegree: 0,
      fanOutEntropyBits: 0,
      branchClosureScore: 100,
      needsLeafReconnection: false,
      summaryKo: "분기 수렴도 100점",
    };
  }

  const idxById = new Map<string, number>();
  let minX = Infinity;
  let maxX = -Infinity;
  nodes.forEach((n, idx) => {
    idxById.set(n.id, idx);
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
  });

  // 선할당 Int32Array(v * 2): [inDeg, outDeg]
  const deg = new Int32Array(v * 2);
  let validEdgeCount = 0;

  for (const a of arrows) {
    const u = idxById.get(a.fromNodeId);
    const w = idxById.get(a.toNodeId);
    if (u !== undefined && w !== undefined && u !== w) {
      deg[u * 2 + 1] = (deg[u * 2 + 1] ?? 0) + 1;
      deg[w * 2] = (deg[w * 2] ?? 0) + 1;
      validEdgeCount += 1;
    }
  }

  let maxOutDegree = 0;
  let entropy = 0;
  for (let i = 0; i < v; i += 1) {
    const outD = deg[i * 2 + 1] ?? 0;
    if (outD > maxOutDegree) maxOutDegree = outD;
    if (validEdgeCount > 0 && outD > 0) {
      const p = outD / validEdgeCount;
      entropy -= p * Math.log2(p);
    }
  }

  // 가장 오른쪽(후반 결말축) 노드를 최종 결말 싱크로 간주하고, 그보다 앞선 막다른 잎(in>=1, out===0)을 미회수 가지로 검출
  let terminalIdx = v - 1;
  let bestScore = -Infinity;
  for (let i = 0; i < v; i += 1) {
    const rankScore = nodes[i]!.x + i * 12;
    if (rankScore > bestScore) {
      bestScore = rankScore;
      terminalIdx = i;
    }
  }

  const spanX = Math.max(1, maxX - minX);
  const droppedLeafNodeIds: string[] = [];
  for (let i = 0; i < v; i += 1) {
    if (i === terminalIdx) continue;
    const inD = deg[i * 2] ?? 0;
    const outD = deg[i * 2 + 1] ?? 0;
    const relX = (nodes[i]!.x - minX) / spanX;
    const isExplicitEnding = /결말|엔딩|에필로그|최종화/u.test(nodes[i]!.titleKo);
    if (inD >= 1 && outD === 0 && !isExplicitEnding && relX < 0.92) {
      droppedLeafNodeIds.push(nodes[i]!.id);
    }
  }

  const fanOutEntropyBits = Number(entropy.toFixed(3));
  const needsLeafReconnection = droppedLeafNodeIds.length > 0;
  const branchClosureScore = Math.max(
    30,
    Math.min(100, 100 - droppedLeafNodeIds.length * 20),
  );

  const summaryKo = needsLeafReconnection
    ? `방치 분기 ${droppedLeafNodeIds.length}곳 · 수렴도 ${branchClosureScore}점`
    : `분기 수렴 ${branchClosureScore}점 (엔트로피 ${fanOutEntropyBits}bit)`;

  return {
    droppedLeafNodeIds,
    maxOutDegree,
    fanOutEntropyBits,
    branchClosureScore,
    needsLeafReconnection,
    summaryKo,
  };
}

export function reconnectDroppedMindmapLeafThreads(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): {
  readonly nextArrows: readonly SpatialQuickArrow[];
  readonly reconnectedCount: number;
  readonly afterReport: MindmapBranchBalanceReport;
} {
  const before = analyzeMindmapBranchEntropyAndDeadEnds(nodes, arrows);
  if (!before.needsLeafReconnection || nodes.length <= 2) {
    return {
      nextArrows: arrows,
      reconnectedCount: 0,
      afterReport: before,
    };
  }

  let terminalNode = nodes[nodes.length - 1]!;
  let bestRank = -Infinity;
  nodes.forEach((n, idx) => {
    const r = n.x + idx * 12;
    if (r > bestRank) {
      bestRank = r;
      terminalNode = n;
    }
  });

  const existingPairs = new Set(arrows.map((a) => `${a.fromNodeId}->${a.toNodeId}`));
  const added: SpatialQuickArrow[] = [];

  for (const leafId of before.droppedLeafNodeIds) {
    if (leafId === terminalNode.id) continue;
    const key = `${leafId}->${terminalNode.id}`;
    const revKey = `${terminalNode.id}->${leafId}`;
    if (existingPairs.has(key) || existingPairs.has(revKey)) continue;
    existingPairs.add(key);
    added.push({
      id: `arrow-rejoin-${leafId}-${terminalNode.id}`,
      boardId: terminalNode.boardId,
      fromNodeId: leafId,
      toNodeId: terminalNode.id,
      labelKo: "복선 회수 합류",
    });
  }

  const nextArrows = [...arrows, ...added];
  return {
    nextArrows,
    reconnectedCount: added.length,
    afterReport: analyzeMindmapBranchEntropyAndDeadEnds(nodes, nextArrows),
  };
}

export function exportMindmapBranchBalanceJson(
  boardTitle: string,
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): string {
  const report = analyzeMindmapBranchEntropyAndDeadEnds(nodes, arrows);
  return JSON.stringify(
    {
      standard: "ToonStudio-Mindmap-Branch-Entropy-Balance-v1",
      boardTitle,
      nodeCount: nodes.length,
      arrowCount: arrows.length,
      ...report,
    },
    null,
    2,
  );
}
