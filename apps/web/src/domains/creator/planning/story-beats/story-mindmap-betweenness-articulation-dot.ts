/**
 * 마인드맵 Brandes 최단경로 매개 중심성(Betweenness Centrality, O(VE)) ·
 * Hopcroft-Tarjan 단절점(Articulation Cut-Vertex) / 브리지 간선(Single-Point-of-Failure) 탐지기 ·
 * 플롯 붕괴 방지 우회 복선 간선 보강기 & 표준 Graphviz DOT(`.dot`) 아키텍처 컴파일러.
 *
 * - 선할당 `Int32Array` CSR 인접 리스트와 `Float64Array` Brandes 의존도 누산 버퍼로 루프 내 힙 할당 없이
 *   서사 허브 병목도와 단일 카드 삭제 시 전체 스토리가 분절되는 단절점 카드를 정밀 적발한다.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";

export interface MindmapNodeBetweennessEntry {
  readonly nodeId: string;
  readonly titleKo: string;
  readonly betweennessNormalized: number;
  readonly isArticulationBottleneck: boolean;
}

export interface MindmapBetweennessArticulationReport {
  readonly entries: readonly MindmapNodeBetweennessEntry[];
  readonly articulationNodeIds: readonly string[];
  readonly bridgeArrowIds: readonly string[];
  readonly dominantBottleneckNodeId: string | null;
  readonly maxBetweenness: number;
  readonly plotResilienceScore: number;
  readonly summaryKo: string;
}

function sanitizeDotText(raw: string): string {
  return raw.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"').replace(/\r?\n/gu, " ").trim();
}

/**
 * 선할당 TypedArray 기반 Brandes 매개 중심성 + Tarjan DFS Lowpoint 단절점/브리지 분석을 수행한다.
 */
export function analyzeMindmapBetweennessAndArticulation(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): MindmapBetweennessArticulationReport {
  const n = nodes.length;
  if (n === 0) {
    return {
      entries: [],
      articulationNodeIds: [],
      bridgeArrowIds: [],
      dominantBottleneckNodeId: null,
      maxBetweenness: 0,
      plotResilienceScore: 100,
      summaryKo: "마인드맵 카드가 없어요.",
    };
  }

  const indexById = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    indexById.set(nodes[i]!.id, i);
  }

  // 유효 간선 필터링 (자기 루프 제외)
  const validU: number[] = [];
  const validV: number[] = [];
  const validArrowIds: string[] = [];
  for (const arrow of arrows) {
    const u = indexById.get(arrow.fromNodeId);
    const v = indexById.get(arrow.toNodeId);
    if (u !== undefined && v !== undefined && u !== v) {
      validU.push(u);
      validV.push(v);
      validArrowIds.push(arrow.id);
    }
  }
  const m = validU.length;

  // 1) 무방향 인접 CSR 구축 (Hopcroft-Tarjan 단절점 & 브리지 탐지용)
  const undirDeg = new Int32Array(n);
  for (let e = 0; e < m; e += 1) {
    undirDeg[validU[e]!]! += 1;
    undirDeg[validV[e]!]! += 1;
  }
  const undirHead = new Int32Array(n + 1);
  for (let i = 0; i < n; i += 1) {
    undirHead[i + 1] = undirHead[i]! + undirDeg[i]!;
  }
  const undirCursor = new Int32Array(undirHead);
  const undirTo = new Int32Array(m * 2);
  const undirEdgeIdx = new Int32Array(m * 2);
  for (let e = 0; e < m; e += 1) {
    const u = validU[e]!;
    const v = validV[e]!;
    const pu = undirCursor[u]!;
    undirTo[pu] = v;
    undirEdgeIdx[pu] = e;
    undirCursor[u] = pu + 1;

    const pv = undirCursor[v]!;
    undirTo[pv] = u;
    undirEdgeIdx[pv] = e;
    undirCursor[v] = pv + 1;
  }

  const tin = new Int32Array(n).fill(-1);
  const low = new Int32Array(n).fill(-1);
  const isArticulation = new Uint8Array(n);
  const isBridgeEdge = new Uint8Array(m);
  let timer = 0;

  const dfsArticulation = (u: number, parentEdge: number, isRoot: boolean) => {
    tin[u] = timer;
    low[u] = timer;
    timer += 1;
    let children = 0;

    for (let p = undirHead[u]!; p < undirHead[u + 1]!; p += 1) {
      const eIdx = undirEdgeIdx[p]!;
      if (eIdx === parentEdge) continue;
      const v = undirTo[p]!;
      if (tin[v]! !== -1) {
        if (tin[v]! < low[u]!) low[u] = tin[v]!;
      } else {
        children += 1;
        dfsArticulation(v, eIdx, false);
        if (low[v]! < low[u]!) low[u] = low[v]!;
        if (!isRoot && low[v]! >= tin[u]!) {
          isArticulation[u] = 1;
        }
        if (low[v]! > tin[u]!) {
          isBridgeEdge[eIdx] = 1;
        }
      }
    }
    if (isRoot && children > 1) {
      isArticulation[u] = 1;
    }
  };

  for (let i = 0; i < n; i += 1) {
    if (tin[i] === -1) {
      dfsArticulation(i, -1, true);
    }
  }

  // 2) 방향 그래프 Brandes 매개 중심성 (O(VE), 선할당 버퍼 재사용)
  const dirDeg = new Int32Array(n);
  for (let e = 0; e < m; e += 1) {
    dirDeg[validU[e]!]! += 1;
  }
  const dirHead = new Int32Array(n + 1);
  for (let i = 0; i < n; i += 1) {
    dirHead[i + 1] = dirHead[i]! + dirDeg[i]!;
  }
  const dirCursor = new Int32Array(dirHead);
  const dirTo = new Int32Array(m);
  for (let e = 0; e < m; e += 1) {
    const u = validU[e]!;
    const pos = dirCursor[u]!;
    dirTo[pos] = validV[e]!;
    dirCursor[u] = pos + 1;
  }

  const cb = new Float64Array(n);
  const queue = new Int32Array(n);
  const stack = new Int32Array(n);
  const dist = new Int32Array(n);
  const sigma = new Float64Array(n);
  const delta = new Float64Array(n);
  // 각 정점 v의 최단경로 선행자 저장 (최대 간선 수 m)
  const predInDeg = new Int32Array(n);
  const predFlat = new Int32Array(Math.max(1, n * n));

  for (let s = 0; s < n; s += 1) {
    dist.fill(-1);
    sigma.fill(0);
    predInDeg.fill(0);

    dist[s] = 0;
    sigma[s] = 1;
    let qHead = 0;
    let qTail = 0;
    let stackTop = 0;
    queue[qTail] = s;
    qTail += 1;

    while (qHead < qTail) {
      const v = queue[qHead]!;
      qHead += 1;
      stack[stackTop] = v;
      stackTop += 1;
      const dv = dist[v]!;
      const sv = sigma[v]!;

      for (let p = dirHead[v]!; p < dirHead[v + 1]!; p += 1) {
        const w = dirTo[p]!;
        if (dist[w] === -1) {
          dist[w] = dv + 1;
          queue[qTail] = w;
          qTail += 1;
        }
        if (dist[w] === dv + 1) {
          sigma[w]! += sv;
          const cnt = predInDeg[w]!;
          if (cnt < n) {
            predFlat[w * n + cnt] = v;
            predInDeg[w] = cnt + 1;
          }
        }
      }
    }

    delta.fill(0);
    while (stackTop > 0) {
      stackTop -= 1;
      const w = stack[stackTop]!;
      const sw = sigma[w]!;
      if (sw > 0) {
        const coeff = (1 + delta[w]!) / sw;
        const pCount = predInDeg[w]!;
        const base = w * n;
        for (let k = 0; k < pCount; k += 1) {
          const v = predFlat[base + k]!;
          delta[v]! += sigma[v]! * coeff;
        }
      }
      if (w !== s) {
        cb[w]! += delta[w]!;
      }
    }
  }

  const normDenom = n > 2 ? (n - 1) * (n - 2) : 1;
  const entries: MindmapNodeBetweennessEntry[] = [];
  const articulationNodeIds: string[] = [];
  let maxBetweenness = 0;
  let dominantBottleneckNodeId: string | null = null;

  for (let i = 0; i < n; i += 1) {
    const node = nodes[i]!;
    const normVal = Number(Math.min(1, (cb[i] ?? 0) / normDenom).toFixed(3));
    const art = isArticulation[i] === 1;
    if (art) articulationNodeIds.push(node.id);
    if (normVal > maxBetweenness || (art && dominantBottleneckNodeId === null)) {
      if (normVal >= maxBetweenness) {
        maxBetweenness = normVal;
        dominantBottleneckNodeId = node.id;
      }
    }
    entries.push({
      nodeId: node.id,
      titleKo: node.titleKo,
      betweennessNormalized: normVal,
      isArticulationBottleneck: art,
    });
  }

  const bridgeArrowIds: string[] = [];
  for (let e = 0; e < m; e += 1) {
    if (isBridgeEdge[e] === 1) {
      bridgeArrowIds.push(validArrowIds[e]!);
    }
  }

  const resilienceRaw =
    n <= 2
      ? 95
      : 100 - articulationNodeIds.length * 16 - Math.max(0, bridgeArrowIds.length - 1) * 7;
  const plotResilienceScore = Math.max(18, Math.min(100, Math.round(resilienceRaw)));

  const summaryKo =
    articulationNodeIds.length > 0
      ? `단절 병목 ${articulationNodeIds.length}곳 · 최대 매개도 ${maxBetweenness.toFixed(2)} · 복원력 ${plotResilienceScore}점`
      : `단일 병목 0곳(이중 연결 안정) · 최대 매개도 ${maxBetweenness.toFixed(2)} · 복원력 ${plotResilienceScore}점`;

  return {
    entries,
    articulationNodeIds,
    bridgeArrowIds,
    dominantBottleneckNodeId,
    maxBetweenness,
    plotResilienceScore,
    summaryKo,
  };
}

export interface ReinforcedMindmapRedundancyResult {
  readonly nextArrows: readonly SpatialQuickArrow[];
  readonly addedBridgeArrows: readonly SpatialQuickArrow[];
  readonly beforeReport: MindmapBetweennessArticulationReport;
  readonly afterReport: MindmapBetweennessArticulationReport;
}

/**
 * 단일 카드 수정·삭제 시 전체 스토리가 단절되는 병목 단절점(`articulationNodeIds`) 전후를 잇는
 * 보조 복선 우회 간선(`복선`)을 자동 생성해 플롯 이중 연결 복원력을 강화한다.
 */
export function reinforceMindmapArticulationRedundancy(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): ReinforcedMindmapRedundancyResult {
  const beforeReport = analyzeMindmapBetweennessAndArticulation(nodes, arrows);
  if (beforeReport.articulationNodeIds.length === 0 || nodes.length < 3) {
    return {
      nextArrows: arrows,
      addedBridgeArrows: [],
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const existingPairs = new Set<string>();
  for (const a of arrows) {
    existingPairs.add(`${a.fromNodeId}->${a.toNodeId}`);
    existingPairs.add(`${a.toNodeId}->${a.fromNodeId}`);
  }

  const boardByNodeId = new Map(nodes.map((n) => [n.id, n.boardId]));
  const addedBridgeArrows: SpatialQuickArrow[] = [];
  for (const artId of beforeReport.articulationNodeIds) {
    const incoming = arrows.filter((a) => a.toNodeId === artId).map((a) => a.fromNodeId);
    const outgoing = arrows.filter((a) => a.fromNodeId === artId).map((a) => a.toNodeId);
    const neighbors = [
      ...new Set([
        ...incoming,
        ...outgoing,
      ]),
    ].filter((id) => id !== artId);

    const uId = incoming[0] ?? neighbors[0];
    const vId = outgoing.find((id) => id !== uId) ?? neighbors.find((id) => id !== uId);
    if (uId && vId && uId !== vId && !existingPairs.has(`${uId}->${vId}`)) {
      existingPairs.add(`${uId}->${vId}`);
      existingPairs.add(`${vId}->${uId}`);
      addedBridgeArrows.push({
        id: `arrow-bypass-${uId}-${vId}`,
        boardId: boardByNodeId.get(uId) ?? "board-root",
        fromNodeId: uId,
        toNodeId: vId,
        labelKo: "복선",
      });
    }
  }

  const nextArrows = [...arrows, ...addedBridgeArrows];
  return {
    nextArrows,
    addedBridgeArrows,
    beforeReport,
    afterReport: analyzeMindmapBetweennessAndArticulation(nodes, nextArrows),
  };
}

/**
 * 마인드맵 그래프와 Brandes 매개 중심성·단절점 진단을 표준 Graphviz DOT(`digraph`) 소스로 직렬화한다.
 */
export function exportMindmapToGraphvizDot(
  boardTitleKo: string,
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
  reportOverride?: MindmapBetweennessArticulationReport,
): string {
  const report = reportOverride ?? analyzeMindmapBetweennessAndArticulation(nodes, arrows);
  const entryMap = new Map(report.entries.map((e) => [e.nodeId, e]));
  const bridgeSet = new Set(report.bridgeArrowIds);

  const lines: string[] = [
    `digraph "${sanitizeDotText(boardTitleKo || "StoryMindmap")}" {`,
    `  rankdir=LR;`,
    `  node [fontname="Pretendard, sans-serif", fontsize=11];`,
    `  edge [fontname="Pretendard, sans-serif", fontsize=10];`,
  ];

  for (const node of nodes) {
    const entry = entryMap.get(node.id);
    const shape = entry?.isArticulationBottleneck ? "doubleoctagon" : "box";
    const style = entry?.isArticulationBottleneck ? "rounded,bold" : "rounded";
    const cbVal = (entry?.betweennessNormalized ?? 0).toFixed(2);
    const label = `${sanitizeDotText(node.titleKo)}\\n[CB=${cbVal}]`;
    lines.push(
      `  "${sanitizeDotText(node.id)}" [label="${label}", shape=${shape}, style="${style}"];`,
    );
  }

  for (const arrow of arrows) {
    const rel = sanitizeDotText(arrow.labelKo?.trim() || "연결");
    const penwidth = bridgeSet.has(arrow.id) ? "2.4" : "1.2";
    const edgeStyle = bridgeSet.has(arrow.id) ? "bold" : "solid";
    lines.push(
      `  "${sanitizeDotText(arrow.fromNodeId)}" -> "${sanitizeDotText(arrow.toNodeId)}" [label="${rel}", penwidth=${penwidth}, style=${edgeStyle}];`,
    );
  }

  lines.push("}");
  return lines.join("\n");
}
