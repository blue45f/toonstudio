/**
 * 마인드맵 서사 그래프 Tarjan 강연결 요소(SCC · 인과 순환 모순 탐지) · 응축 DAG 최장 임계 경로(Critical-Path Narrative Spine) ·
 * 허브 결절점 분석 및 순환 피드백 자동 해소(DAG 정칙화) 엔진.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
  SpatialStoryBoardDocument,
} from "../studio-spatial-story-board-canvas";

export interface MindmapCausalTopologyReport {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly cycleCount: number;
  readonly cycleNodeIds: readonly string[];
  readonly backEdgeArrowIds: readonly string[];
  readonly criticalPathNodeIds: readonly string[];
  readonly criticalPathLength: number;
  readonly hubNodeId: string | null;
  readonly isolatedNodeCount: number;
  readonly topologyScore: number;
  readonly summaryKo: string;
}

/**
 * 선할당 `Int32Array` 위에서 O(V + E) Tarjan SCC 및 응축 DAG 최장 경로 동적 계획법을 실행해
 * 마인드맵의 인과 순환 모순(`A -> B -> A`), 메인 서사 스파인(임계 경로), 중심 허브 카드를 정밀 분석한다.
 */
export function analyzeMindmapCausalTopology(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): MindmapCausalTopologyReport {
  const vCount = nodes.length;
  if (vCount === 0) {
    return {
      nodeCount: 0,
      edgeCount: 0,
      cycleCount: 0,
      cycleNodeIds: [],
      backEdgeArrowIds: [],
      criticalPathNodeIds: [],
      criticalPathLength: 0,
      hubNodeId: null,
      isolatedNodeCount: 0,
      topologyScore: 100,
      summaryKo: "카드를 추가하면 메인 서사 스파인과 인과 순환 여부를 분석해요.",
    };
  }

  const idToIdx = new Map<string, number>();
  nodes.forEach((n, idx) => idToIdx.set(n.id, idx));

  const validEdges: { readonly arrowId: string; readonly u: number; readonly v: number }[] = [];
  const inDeg = new Int32Array(vCount);
  const outDeg = new Int32Array(vCount);

  for (const arrow of arrows) {
    const u = idToIdx.get(arrow.fromNodeId);
    const v = idToIdx.get(arrow.toNodeId);
    if (u === undefined || v === undefined) continue;
    validEdges.push({ arrowId: arrow.id, u, v });
    outDeg[u] = (outDeg[u] ?? 0) + 1;
    inDeg[v] = (inDeg[v] ?? 0) + 1;
  }

  // CSR 인접 리스트 구성
  const headOffset = new Int32Array(vCount + 1);
  for (let i = 0; i < vCount; i += 1) {
    headOffset[i + 1] = (headOffset[i] ?? 0) + (outDeg[i] ?? 0);
  }
  const adjTargets = new Int32Array(validEdges.length);
  const adjArrowIdx = new Int32Array(validEdges.length);
  const writeCursor = new Int32Array(headOffset);

  validEdges.forEach((e, eIdx) => {
    const pos = writeCursor[e.u] ?? 0;
    adjTargets[pos] = e.v;
    adjArrowIdx[pos] = eIdx;
    writeCursor[e.u] = pos + 1;
  });

  // 1) Tarjan SCC (비재귀 명시적 호출 스택으로 깊은 그래프 스택 오버플로 원천 차단)
  const disc = new Int32Array(vCount).fill(-1);
  const low = new Int32Array(vCount).fill(-1);
  const onStack = new Uint8Array(vCount);
  const sccId = new Int32Array(vCount).fill(-1);
  const sccStack = new Int32Array(vCount);
  let sccTop = 0;
  let timer = 0;
  let sccCount = 0;
  const sccSizes: number[] = [];

  const callNode = new Int32Array(vCount);
  const callEdgeIter = new Int32Array(vCount);

  for (let root = 0; root < vCount; root += 1) {
    if ((disc[root] ?? -1) !== -1) continue;
    let callDepth = 0;
    callNode[0] = root;
    callEdgeIter[0] = headOffset[root] ?? 0;
    disc[root] = timer;
    low[root] = timer;
    timer += 1;
    sccStack[sccTop] = root;
    sccTop += 1;
    onStack[root] = 1;

    while (callDepth >= 0) {
      const u = callNode[callDepth] ?? 0;
      const iter = callEdgeIter[callDepth] ?? 0;
      const endIter = headOffset[u + 1] ?? 0;

      if (iter < endIter) {
        callEdgeIter[callDepth] = iter + 1;
        const v = adjTargets[iter] ?? 0;
        if ((disc[v] ?? -1) === -1) {
          callDepth += 1;
          callNode[callDepth] = v;
          callEdgeIter[callDepth] = headOffset[v] ?? 0;
          disc[v] = timer;
          low[v] = timer;
          timer += 1;
          sccStack[sccTop] = v;
          sccTop += 1;
          onStack[v] = 1;
        } else if ((onStack[v] ?? 0) === 1) {
          if ((disc[v] ?? 0) < (low[u] ?? 0)) low[u] = disc[v] ?? 0;
        }
      } else {
        if ((low[u] ?? 0) === (disc[u] ?? 0)) {
          let memberCount = 0;
          while (sccTop > 0) {
            sccTop -= 1;
            const w = sccStack[sccTop] ?? 0;
            onStack[w] = 0;
            sccId[w] = sccCount;
            memberCount += 1;
            if (w === u) break;
          }
          sccSizes.push(memberCount);
          sccCount += 1;
        }
        callDepth -= 1;
        if (callDepth >= 0) {
          const parent = callNode[callDepth] ?? 0;
          if ((low[u] ?? 0) < (low[parent] ?? 0)) low[parent] = low[u] ?? 0;
        }
      }
    }
  }

  // 비자명 순환(크기 >= 2 SCC 또는 자기 루프 u === v) 검출
  const selfLoopNodes = new Set<number>();
  const backEdgeArrowIds: string[] = [];
  for (const e of validEdges) {
    if (e.u === e.v) {
      selfLoopNodes.add(e.u);
      backEdgeArrowIds.push(e.arrowId);
    } else if (sccId[e.u] === sccId[e.v] && (disc[e.v] ?? 0) < (disc[e.u] ?? 0)) {
      backEdgeArrowIds.push(e.arrowId);
    }
  }

  let cycleCount = 0;
  const cycleNodeIds: string[] = [];
  for (let c = 0; c < sccCount; c += 1) {
    if ((sccSizes[c] ?? 0) >= 2) cycleCount += 1;
  }
  for (let i = 0; i < vCount; i += 1) {
    const cid = sccId[i] ?? 0;
    if ((sccSizes[cid] ?? 0) >= 2 || selfLoopNodes.has(i)) {
      if (selfLoopNodes.has(i) && (sccSizes[cid] ?? 0) === 1) cycleCount += 1;
      cycleNodeIds.push(nodes[i]!.id);
    }
  }

  // 2) 응축 DAG 위에서 최장 임계 경로(Critical Path) 동적 계획법
  // Tarjan 완료 역순(c = sccCount - 1 .. 0)은 정확히 응축 DAG의 위상 정렬(Topological Order)!
  const sccRepNode = new Int32Array(sccCount).fill(-1);
  for (let i = 0; i < vCount; i += 1) {
    const cid = sccId[i] ?? 0;
    if ((sccRepNode[cid] ?? -1) === -1) sccRepNode[cid] = i;
  }

  const dpLen = new Int32Array(sccCount).fill(1);
  const dpNextScc = new Int32Array(sccCount).fill(-1);

  // c = 0 이 싱크(가장 먼저 팝), c = sccCount - 1 이 소스이므로 c = 0 .. sccCount - 1 순으로 후속 최대 길이 계산
  for (let i = 0; i < vCount; i += 1) {
    // 각 SCC별 나가는 간선은 c 오름차순 루프에서 참조
  }
  const sccOutNeighbors: number[][] = Array.from({ length: sccCount }, () => []);
  for (const e of validEdges) {
    const cu = sccId[e.u] ?? 0;
    const cv = sccId[e.v] ?? 0;
    if (cu !== cv) {
      // Tarjan 성질상 간선 cu -> cv 이면 항상 cu > cv
      sccOutNeighbors[cu]!.push(cv);
    }
  }

  let bestStartScc = sccCount - 1;
  let bestPathLen = 1;
  for (let c = 0; c < sccCount; c += 1) {
    for (const nextC of sccOutNeighbors[c]!) {
      const cand = 1 + (dpLen[nextC] ?? 1);
      if (cand > (dpLen[c] ?? 1)) {
        dpLen[c] = cand;
        dpNextScc[c] = nextC;
      }
    }
    if ((dpLen[c] ?? 1) >= bestPathLen) {
      bestPathLen = dpLen[c] ?? 1;
      bestStartScc = c;
    }
  }

  const criticalPathNodeIds: string[] = [];
  let cursorScc = bestStartScc;
  while (cursorScc >= 0 && criticalPathNodeIds.length < vCount) {
    const rep = sccRepNode[cursorScc] ?? -1;
    if (rep >= 0) criticalPathNodeIds.push(nodes[rep]!.id);
    cursorScc = dpNextScc[cursorScc] ?? -1;
  }

  // 3) 중심 결절 허브 및 고립 카드 집계
  let isolatedNodeCount = 0;
  let maxDeg = -1;
  let hubNodeId: string | null = null;
  for (let i = 0; i < vCount; i += 1) {
    const deg = (inDeg[i] ?? 0) + (outDeg[i] ?? 0);
    if (deg === 0 && vCount > 1) isolatedNodeCount += 1;
    if (deg > maxDeg) {
      maxDeg = deg;
      hubNodeId = nodes[i]!.id;
    }
  }

  const topologyScore = Math.max(
    25,
    Math.min(
      100,
      100 - cycleCount * 22 - isolatedNodeCount * 9 + Math.min(8, criticalPathNodeIds.length * 2),
    ),
  );

  const summaryKo = `서사 스파인 ${criticalPathNodeIds.length}단계 · 위상 점수 ${topologyScore}점${
    cycleCount > 0 ? ` · 인과 순환 ${cycleCount}곳` : ""
  }${isolatedNodeCount > 0 ? ` · 고립 카드 ${isolatedNodeCount}장` : ""}`;

  return {
    nodeCount: vCount,
    edgeCount: validEdges.length,
    cycleCount,
    cycleNodeIds,
    backEdgeArrowIds,
    criticalPathNodeIds,
    criticalPathLength: criticalPathNodeIds.length,
    hubNodeId,
    isolatedNodeCount,
    topologyScore,
    summaryKo,
  };
}

/**
 * 마인드맵 보드 내 순환 모순 역방향 화살표(Back-Edge)를 안전하게 제거해 비순환 인과 DAG를 복원한다.
 */
export function breakMindmapCausalCycles(
  doc: SpatialStoryBoardDocument,
  boardId = doc.rootBoardId,
): {
  readonly nextDocument: SpatialStoryBoardDocument;
  readonly removedArrowCount: number;
  readonly afterReport: MindmapCausalTopologyReport;
} {
  let workingArrows = [...doc.arrows];
  let removedArrowCount = 0;

  for (let guard = 0; guard < 16; guard += 1) {
    const boardNodes = doc.nodes.filter((n) => n.boardId === boardId);
    const boardArrows = workingArrows.filter((a) => a.boardId === boardId);
    const report = analyzeMindmapCausalTopology(boardNodes, boardArrows);
    if (report.cycleCount === 0 || report.backEdgeArrowIds.length === 0) {
      const nextDocument = removedArrowCount > 0 ? { ...doc, arrows: workingArrows } : doc;
      return { nextDocument, removedArrowCount, afterReport: report };
    }
    const dropSet = new Set(report.backEdgeArrowIds);
    workingArrows = workingArrows.filter((a) => !dropSet.has(a.id));
    removedArrowCount += dropSet.size;
  }

  const finalNodes = doc.nodes.filter((n) => n.boardId === boardId);
  const finalArrows = workingArrows.filter((a) => a.boardId === boardId);
  return {
    nextDocument: { ...doc, arrows: workingArrows },
    removedArrowCount,
    afterReport: analyzeMindmapCausalTopology(finalNodes, finalArrows),
  };
}
