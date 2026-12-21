/**
 * 마인드맵 Watts-Strogatz 스몰월드 서사 지수($\sigma_{\text{SW}}$) · 국소 삼각 클러스터링 계수($C$) ·
 * Floyd-Warshall 전쌍 최단경로 특성 거리($L$) 분석기 & 장거리 복선 콜백 지름길(Shortcut) 합성기(`.smallworld.json`).
 *
 * - 선할당 `Uint8Array(V * V)` 무향 인접 행렬과 `Int32Array(V * V)` Floyd-Warshall 거리 행렬 위에서
 *   단조로운 일직선 체인($C = 0$, 큰 $L$)을 진단하고 원거리 서사 회수 브리지 화살표를 제안한다.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";

export interface MindmapSmallWorldReport {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly clusteringCoefficientC: number;
  readonly characteristicPathLengthL: number;
  readonly smallWorldSigma: number;
  readonly triangleCount: number;
  readonly needsCallbackShortcut: boolean;
  readonly summaryKo: string;
}

const INF_DIST = 1_000_000;

export function analyzeMindmapSmallWorldTopology(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): MindmapSmallWorldReport {
  const v = nodes.length;
  if (v < 3) {
    return {
      nodeCount: v,
      edgeCount: arrows.length,
      clusteringCoefficientC: 0,
      characteristicPathLengthL: v === 2 ? 1 : 0,
      smallWorldSigma: 1,
      triangleCount: 0,
      needsCallbackShortcut: false,
      summaryKo: "스몰월드 분석 최소 카드(3장) 미만",
    };
  }

  const idxById = new Map<string, number>();
  nodes.forEach((n, idx) => idxById.set(n.id, idx));

  // 선할당 Uint8Array 무향 인접 행렬 A & Int32Array Floyd-Warshall 거리 행렬 D
  const adj = new Uint8Array(v * v);
  const dist = new Int32Array(v * v).fill(INF_DIST);
  const deg = new Int32Array(v);

  for (let i = 0; i < v; i += 1) {
    dist[i * v + i] = 0;
  }

  let undirectedEdgeCount = 0;
  for (const arrow of arrows) {
    const a = idxById.get(arrow.fromNodeId);
    const b = idxById.get(arrow.toNodeId);
    if (a === undefined || b === undefined || a === b) continue;
    if (adj[a * v + b] === 0) {
      adj[a * v + b] = 1;
      adj[b * v + a] = 1;
      dist[a * v + b] = 1;
      dist[b * v + a] = 1;
      deg[a] = (deg[a] ?? 0) + 1;
      deg[b] = (deg[b] ?? 0) + 1;
      undirectedEdgeCount += 1;
    }
  }

  // Floyd-Warshall O(V^3)
  for (let k = 0; k < v; k += 1) {
    const kRow = k * v;
    for (let i = 0; i < v; i += 1) {
      const ik = dist[i * v + k] ?? INF_DIST;
      if (ik >= INF_DIST) continue;
      const iRow = i * v;
      for (let j = 0; j < v; j += 1) {
        const cand = ik + (dist[kRow + j] ?? INF_DIST);
        if (cand < (dist[iRow + j] ?? INF_DIST)) {
          dist[iRow + j] = cand;
        }
      }
    }
  }

  let reachablePairs = 0;
  let pathSum = 0;
  for (let i = 0; i < v; i += 1) {
    for (let j = i + 1; j < v; j += 1) {
      const d = dist[i * v + j] ?? INF_DIST;
      if (d < INF_DIST) {
        reachablePairs += 1;
        pathSum += d;
      }
    }
  }
  const characteristicPathLengthL =
    reachablePairs > 0 ? Number((pathSum / reachablePairs).toFixed(3)) : 0;

  // 국소 클러스터링 계수 C_i = 2 * triangles_i / (k_i * (k_i - 1))
  let localCSum = 0;
  let totalTriangles3x = 0;
  for (let i = 0; i < v; i += 1) {
    const ki = deg[i] ?? 0;
    if (ki < 2) continue;
    let tri = 0;
    for (let a = 0; a < v; a += 1) {
      if (adj[i * v + a] === 0) continue;
      for (let b = a + 1; b < v; b += 1) {
        if (adj[i * v + b] === 1 && adj[a * v + b] === 1) {
          tri += 1;
        }
      }
    }
    totalTriangles3x += tri;
    localCSum += (2 * tri) / (ki * (ki - 1));
  }

  const clusteringCoefficientC = Number((localCSum / v).toFixed(3));
  const triangleCount = Math.round(totalTriangles3x / 3);

  const meanDeg = Math.max(1.05, (2 * undirectedEdgeCount) / v);
  const cRand = Math.max(0.05, meanDeg / v);
  const lRand = Math.max(1, Math.log(v) / Math.log(Math.max(1.5, meanDeg)));
  const normL = characteristicPathLengthL > 0 ? characteristicPathLengthL / lRand : 1;
  const smallWorldSigma = Number(
    ((Math.max(0.04, clusteringCoefficientC) / cRand) / Math.max(0.5, normL)).toFixed(2),
  );

  const needsCallbackShortcut =
    v >= 4 && (triangleCount === 0 || characteristicPathLengthL > 2.25);

  const summaryKo = `스몰월드 σ=${smallWorldSigma} · 삼각결속 ${triangleCount}개 · 평균거리 L=${characteristicPathLengthL}`;

  return {
    nodeCount: v,
    edgeCount: undirectedEdgeCount,
    clusteringCoefficientC,
    characteristicPathLengthL,
    smallWorldSigma,
    triangleCount,
    needsCallbackShortcut,
    summaryKo,
  };
}

/**
 * 가장 멀리 떨어진 서사 체인 양 끝단과 중간 허브를 연결하는 복선 회수 지름길(Shortcut)을 추가해 삼각 결속과 스몰월드 밀도를 높인다.
 */
export function weaveSmallWorldCallbackShortcuts(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): {
  readonly nextArrows: readonly SpatialQuickArrow[];
  readonly addedCount: number;
  readonly afterReport: MindmapSmallWorldReport;
} {
  const v = nodes.length;
  if (v < 3) {
    return {
      nextArrows: arrows,
      addedCount: 0,
      afterReport: analyzeMindmapSmallWorldTopology(nodes, arrows),
    };
  }

  const existingPairs = new Set<string>();
  for (const a of arrows) {
    existingPairs.add(`${a.fromNodeId}::${a.toNodeId}`);
    existingPairs.add(`${a.toNodeId}::${a.fromNodeId}`);
  }

  const boardId = nodes[0]!.boardId;
  const added: SpatialQuickArrow[] = [];

  // 1) 열린 2-홉 경로 (u - mid - w) 중 가장 간격이 먼 쌍을 닫아 삼각 갈등·복선 고리 형성
  const neighbors = new Map<string, string[]>();
  for (const n of nodes) neighbors.set(n.id, []);
  for (const a of arrows) {
    neighbors.get(a.fromNodeId)?.push(a.toNodeId);
    neighbors.get(a.toNodeId)?.push(a.fromNodeId);
  }

  for (const mid of nodes) {
    const nbrs = neighbors.get(mid.id) ?? [];
    if (nbrs.length < 2) continue;
    for (let i = 0; i < nbrs.length && added.length < 2; i += 1) {
      for (let j = i + 1; j < nbrs.length && added.length < 2; j += 1) {
        const u = nbrs[i]!;
        const w = nbrs[j]!;
        if (u === w || existingPairs.has(`${u}::${w}`)) continue;
        existingPairs.add(`${u}::${w}`);
        added.push({
          id: `sw-shortcut-${u}-${w}`,
          boardId,
          fromNodeId: u,
          toNodeId: w,
          labelKo: "복선 회수",
        });
      }
    }
  }

  // 2) 만약 그래프에 간선이 거의 없다면 첫 노드와 마지막 노드 사이에 장거리 콜백 브리지 추가
  if (added.length === 0) {
    const first = nodes[0]!;
    const last = nodes[v - 1]!;
    if (first.id !== last.id && !existingPairs.has(`${first.id}::${last.id}`)) {
      added.push({
        id: `sw-shortcut-${first.id}-${last.id}`,
        boardId,
        fromNodeId: first.id,
        toNodeId: last.id,
        labelKo: "복선 회수",
      });
    }
  }

  const nextArrows = [...arrows, ...added];
  return {
    nextArrows,
    addedCount: added.length,
    afterReport: analyzeMindmapSmallWorldTopology(nodes, nextArrows),
  };
}

export function exportMindmapSmallWorldJson(
  boardTitle: string,
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): string {
  const report = analyzeMindmapSmallWorldTopology(nodes, arrows);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-Watts-Strogatz-SmallWorld-v1",
      boardTitle,
      ...report,
    },
    null,
    2,
  );
}
