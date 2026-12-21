/**
 * 스펙트럼 그래프 이론(Spectral Graph Laplacian L = D - A) 기반 마인드맵 서사 군집 분할기 ·
 * 레일리 몫 직교 디플레이션 거듭제곱법(Deflated Power Iteration) 피들러 고유값(λ₂ 대수적 연결도) &
 * 피들러 고유벡터(v₂) 산출 · 고립 서브플롯 단절 진단 · 4막(기·승·전·결) 스펙트럼 클러스터링 및
 * Gephi · yEd · Cytoscape 표준 GraphML(`.graphml`) 상호운용 출고 엔진.
 */
import type { SpatialBoardNode, SpatialQuickArrow } from "../studio-spatial-story-board-canvas";

export type NarrativeSpectralActId = "act1-setup" | "act2-rising" | "act3-twist" | "act4-climax";

export interface MindmapNodeSpectralCluster {
  readonly nodeId: string;
  readonly titleKo: string;
  readonly fiedlerCoord: number;
  readonly actCluster: NarrativeSpectralActId;
  readonly actLabelKo: string;
  readonly degree: number;
}

export interface MindmapSpectralLaplacianReport {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly connectedComponents: number;
  /** 대수적 연결도(Algebraic Connectivity, Fiedler eigenvalue λ₂ >= 0) — 0이면 단절, 작을수록 병목 취약 */
  readonly algebraicConnectivityLambda2: number;
  /** 브리지 병목 간선 목록 (피들러 좌표 차가 큰 이종 서사 막 간 전이 간선) */
  readonly actBridgeArrowIds: readonly string[];
  readonly nodeClusters: readonly MindmapNodeSpectralCluster[];
  readonly actCounts: Readonly<Record<NarrativeSpectralActId, number>>;
  readonly summaryKo: string;
}

const ACT_LABELS_KO: Readonly<Record<NarrativeSpectralActId, string>> = Object.freeze({
  "act1-setup": "1막 발단",
  "act2-rising": "2막 전개",
  "act3-twist": "3막 전환",
  "act4-climax": "4막 절정",
});

function countConnectedComponentsUnionFind(
  n: number,
  adjMatrix: Float64Array,
): number {
  if (n === 0) return 0;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i += 1) parent[i] = i;

  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]!]!;
      cur = parent[cur]!;
    }
    return cur;
  };

  let comps = n;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if ((adjMatrix[i * n + j] ?? 0) > 0) {
        const ri = find(i);
        const rj = find(j);
        if (ri !== rj) {
          parent[ri] = rj;
          comps -= 1;
        }
      }
    }
  }
  return comps;
}

/**
 * 마인드맵의 무방향 대칭 그래프 라플라시안 L = D - A 에 대해
 * 상수 고유벡터 1/√N 성분을 매 스텝 직교 제거(Orthogonal Deflation)하는 시프트 역방향 거듭제곱법
 * (I - αL)v 로 최소 비자명 고유값 λ₂(피들러 값)와 피들러 벡터 v₂를 선할당 `Float64Array` 루프로 계산한다.
 */
export function analyzeMindmapSpectralLaplacian(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): MindmapSpectralLaplacianReport {
  const n = nodes.length;
  const emptyCounts: Record<NarrativeSpectralActId, number> = {
    "act1-setup": 0,
    "act2-rising": 0,
    "act3-twist": 0,
    "act4-climax": 0,
  };

  if (n === 0) {
    return {
      nodeCount: 0,
      edgeCount: 0,
      connectedComponents: 0,
      algebraicConnectivityLambda2: 0,
      actBridgeArrowIds: [],
      nodeClusters: [],
      actCounts: emptyCounts,
      summaryKo: "카드를 추가하면 라플라시안 피들러 연결도와 4막 서사 군집을 분석해요.",
    };
  }

  const indexById = new Map(nodes.map((nd, idx) => [nd.id, idx]));
  const adj = new Float64Array(n * n);
  const deg = new Float64Array(n);
  let validEdgeCount = 0;

  for (const ar of arrows) {
    const u = indexById.get(ar.fromNodeId);
    const v = indexById.get(ar.toNodeId);
    if (u === undefined || v === undefined || u === v) continue;
    if ((adj[u * n + v] ?? 0) === 0) {
      validEdgeCount += 1;
    }
    adj[u * n + v] = 1;
    adj[v * n + u] = 1;
  }

  let maxDeg = 0;
  for (let i = 0; i < n; i += 1) {
    let d = 0;
    for (let j = 0; j < n; j += 1) {
      d += adj[i * n + j] ?? 0;
    }
    deg[i] = d;
    if (d > maxDeg) maxDeg = d;
  }

  const connectedComponents = countConnectedComponentsUnionFind(n, adj);
  const fiedler = new Float64Array(n);

  let lambda2 = 0;
  if (n >= 2 && connectedComponents === 1 && maxDeg > 0) {
    // 결정론적 비퇴화 초기 벡터 (노드 x좌표 + 인덱스 선형 경사) 후 평균 0 직교 투영
    let meanInit = 0;
    for (let i = 0; i < n; i += 1) {
      fiedler[i] = (nodes[i]!.x * 0.0013) + (i + 1) / n;
      meanInit += fiedler[i]!;
    }
    meanInit /= n;
    let initNorm = 0;
    for (let i = 0; i < n; i += 1) {
      fiedler[i] = fiedler[i]! - meanInit;
      initNorm += fiedler[i]! * fiedler[i]!;
    }
    initNorm = Math.sqrt(initNorm) || 1;
    for (let i = 0; i < n; i += 1) {
      fiedler[i] = fiedler[i]! / initNorm;
    }

    // M = (2 * maxDeg + 0.5) * I - L 은 양정치 행렬이며, L의 최소 비영 고유벡터 v₂가 M의 최대 고유벡터(1 제외)가 된다!
    const shift = 2 * maxDeg + 0.5;
    const nextVec = new Float64Array(n);
    const lapVec = new Float64Array(n);

    for (let iter = 0; iter < 72; iter += 1) {
      // lapVec = L * fiedler, nextVec = shift * fiedler - L * fiedler
      let meanNext = 0;
      for (let i = 0; i < n; i += 1) {
        let lv = (deg[i] ?? 0) * (fiedler[i] ?? 0);
        const rowOff = i * n;
        for (let j = 0; j < n; j += 1) {
          const w = adj[rowOff + j] ?? 0;
          if (w !== 0) lv -= w * (fiedler[j] ?? 0);
        }
        lapVec[i] = lv;
        const mv = shift * (fiedler[i] ?? 0) - lv;
        nextVec[i] = mv;
        meanNext += mv;
      }

      // 1/√N 고유공간 직교 디플레이션 (평균 제거) + L2 정규화
      meanNext /= n;
      let normSq = 0;
      for (let i = 0; i < n; i += 1) {
        const centered = (nextVec[i] ?? 0) - meanNext;
        nextVec[i] = centered;
        normSq += centered * centered;
      }
      const invNorm = normSq > 1e-18 ? 1 / Math.sqrt(normSq) : 0;
      for (let i = 0; i < n; i += 1) {
        fiedler[i] = (nextVec[i] ?? 0) * invNorm;
      }
    }

    // 방향 부호 표준화: 첫 번째 노드(또는 x좌표 최소 노드)가 음수(1막 측)가 되도록 정렬
    let leftMostIdx = 0;
    for (let i = 1; i < n; i += 1) {
      if (nodes[i]!.x < nodes[leftMostIdx]!.x) leftMostIdx = i;
    }
    if ((fiedler[leftMostIdx] ?? 0) > 0) {
      for (let i = 0; i < n; i += 1) fiedler[i] = -(fiedler[i] ?? 0);
    }

    // 레일리 몫 λ₂ = v₂ᵀ L v₂ (v₂는 단위 노름)
    let rayleigh = 0;
    for (let i = 0; i < n; i += 1) {
      let lv = (deg[i] ?? 0) * (fiedler[i] ?? 0);
      const rowOff = i * n;
      for (let j = 0; j < n; j += 1) {
        const w = adj[rowOff + j] ?? 0;
        if (w !== 0) lv -= w * (fiedler[j] ?? 0);
      }
      rayleigh += (fiedler[i] ?? 0) * lv;
    }
    lambda2 = Math.max(0, Number(rayleigh.toFixed(4)));
  } else if (n >= 2) {
    // 비연결 그래프(λ₂ = 0): 공간 x좌표 순위로 연속 피들러 대리 좌표 부여
    for (let i = 0; i < n; i += 1) {
      fiedler[i] = -1 + (2 * i) / Math.max(1, n - 1);
    }
    lambda2 = 0;
  }

  // 피들러 좌표 순위 기반 4막 사분위 클러스터 배정
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => (fiedler[a] ?? 0) - (fiedler[b] ?? 0),
  );
  const clusterByIdx = new Array<NarrativeSpectralActId>(n);
  order.forEach((nodeIdx, rank) => {
    const q = n <= 1 ? 0 : rank / n;
    const act: NarrativeSpectralActId =
      q < 0.25
        ? "act1-setup"
        : q < 0.5
          ? "act2-rising"
          : q < 0.75
            ? "act3-twist"
            : "act4-climax";
    clusterByIdx[nodeIdx] = act;
    emptyCounts[act] += 1;
  });

  const nodeClusters: MindmapNodeSpectralCluster[] = nodes.map((nd, i) => {
    const act = clusterByIdx[i] ?? "act1-setup";
    return {
      nodeId: nd.id,
      titleKo: nd.titleKo,
      fiedlerCoord: Number((fiedler[i] ?? 0).toFixed(4)),
      actCluster: act,
      actLabelKo: ACT_LABELS_KO[act],
      degree: deg[i] ?? 0,
    };
  });

  const actBridgeArrowIds: string[] = [];
  for (const ar of arrows) {
    const u = indexById.get(ar.fromNodeId);
    const v = indexById.get(ar.toNodeId);
    if (u === undefined || v === undefined) continue;
    if (clusterByIdx[u] !== clusterByIdx[v]) {
      actBridgeArrowIds.push(ar.id);
    }
  }

  const summaryKo =
    connectedComponents > 1
      ? `단절 서브플롯 ${connectedComponents}덩어리(λ₂=0) · 막 전환 브리지 ${actBridgeArrowIds.length}개`
      : `라플라시안 연결도 λ₂=${lambda2} · 4막 스펙트럼 군집 · 브리지 ${actBridgeArrowIds.length}개`;

  return {
    nodeCount: n,
    edgeCount: validEdgeCount,
    connectedComponents,
    algebraicConnectivityLambda2: lambda2,
    actBridgeArrowIds,
    nodeClusters,
    actCounts: emptyCounts,
    summaryKo,
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/**
 * Gephi · yEd · Cytoscape · NetworkX 표준 GraphML 1.0(`.graphml`) 문서로 마인드맵과 피들러 4막 군집 메타데이터를 내보낸다.
 */
export function exportMindmapToGraphMlXml(
  boardTitleKo: string,
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): string {
  const spectral = analyzeMindmapSpectralLaplacian(nodes, arrows);
  const clusterById = new Map(spectral.nodeClusters.map((c) => [c.nodeId, c]));

  const nodeElements = nodes
    .map((nd) => {
      const cl = clusterById.get(nd.id);
      return [
        `    <node id="${escapeXml(nd.id)}">`,
        `      <data key="d_title">${escapeXml(nd.titleKo)}</data>`,
        `      <data key="d_act">${escapeXml(cl?.actLabelKo ?? "1막 발단")}</data>`,
        `      <data key="d_fiedler">${cl?.fiedlerCoord ?? 0}</data>`,
        `      <data key="d_x">${Math.round(nd.x)}</data>`,
        `      <data key="d_y">${Math.round(nd.y)}</data>`,
        `    </node>`,
      ].join("\n");
    })
    .join("\n");

  const edgeElements = arrows
    .map(
      (ar) =>
        `    <edge id="${escapeXml(ar.id)}" source="${escapeXml(ar.fromNodeId)}" target="${escapeXml(ar.toNodeId)}"><data key="d_rel">${escapeXml(ar.labelKo?.trim() || "연결")}</data></edge>`,
    )
    .join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<graphml xmlns="http://graphml.graphdrawing.org/xmlns">`,
    `  <key id="d_title" for="node" attr.name="label" attr.type="string" />`,
    `  <key id="d_act" for="node" attr.name="spectralAct" attr.type="string" />`,
    `  <key id="d_fiedler" for="node" attr.name="fiedlerCoord" attr.type="double" />`,
    `  <key id="d_x" for="node" attr.name="x" attr.type="int" />`,
    `  <key id="d_y" for="node" attr.name="y" attr.type="int" />`,
    `  <key id="d_rel" for="edge" attr.name="relation" attr.type="string" />`,
    `  <graph id="${escapeXml(boardTitleKo.trim() || "StoryMindmap")}" edgedefault="directed">`,
    nodeElements,
    edgeElements,
    `  </graph>`,
    `</graphml>\n`,
  ].join("\n");
}
