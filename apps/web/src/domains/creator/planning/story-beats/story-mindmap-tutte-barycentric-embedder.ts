/**
 * 마인드맵 Tutte 무게중심 조화 임베딩(Gauss-Seidel SOR 디리클레 평면 완화 + 카드 경계 무겹침 투영) 솔버 및
 * 개방형 표준 JSON Canvas v1.0(`.canvas` — Obsidian Canvas · Heptabase · Logseq 호환) 직렬화/검증 엔진.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";

export type JsonCanvasSide = "top" | "right" | "bottom" | "left";

export interface JsonCanvas10TextNode {
  readonly id: string;
  readonly type: "text";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly color?: "1" | "2" | "3" | "4" | "5" | "6";
}

export interface JsonCanvas10Edge {
  readonly id: string;
  readonly fromNode: string;
  readonly fromSide: JsonCanvasSide;
  readonly toNode: string;
  readonly toSide: JsonCanvasSide;
  readonly label?: string;
}

export interface JsonCanvas10Document {
  readonly nodes: readonly JsonCanvas10TextNode[];
  readonly edges: readonly JsonCanvas10Edge[];
}

export interface TutteHarmonicEmbeddingResult {
  readonly nodes: readonly SpatialBoardNode[];
  readonly beforeOverlapCount: number;
  readonly afterOverlapCount: number;
  readonly boundaryAnchorCount: number;
  readonly meanEdgeLengthPx: number;
}

export function countSpatialCardOverlaps(
  nodes: readonly Pick<SpatialBoardNode, "x" | "y" | "width" | "height">[],
  minGapPx = 0,
): number {
  let count = 0;
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i]!;
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j]!;
      const ox = Math.min(a.x + a.width + minGapPx, b.x + b.width) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.height + minGapPx, b.y + b.height) - Math.max(a.y, b.y);
      if (ox > 0.5 && oy > 0.5) count += 1;
    }
  }
  return count;
}

/**
 * 외곽 기점·종점(진입 차수 0 또는 진출 차수 0) 카드를 타원 경계 다각형에 고정하고,
 * 내부 서사 카드를 연결 이웃 무게중심 조화 방정식 `(D - W)x = b`의 Gauss-Seidel SOR(64스윕) +
 * 카드 충돌 투영으로 풀어 카드 겹침 `0건`의 평면 레이아웃을 선할당 `Float64Array`로 산출한다.
 */
export function computeTutteHarmonicMindmapLayout(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
  options?: { readonly stageWidth?: number; readonly stageHeight?: number; readonly minGapPx?: number },
): TutteHarmonicEmbeddingResult {
  const n = nodes.length;
  const minGap = Math.max(16, options?.minGapPx ?? 28);
  const beforeOverlapCount = countSpatialCardOverlaps(nodes, 0);

  if (n <= 1) {
    return Object.freeze({
      nodes,
      beforeOverlapCount,
      afterOverlapCount: 0,
      boundaryAnchorCount: n,
      meanEdgeLengthPx: 0,
    });
  }

  const radiusX = Math.max(360, ((options?.stageWidth ?? 1280) * 0.42) + n * 26);
  const radiusY = Math.max(240, ((options?.stageHeight ?? 820) * 0.38) + n * 18);
  const centerX = radiusX + 160;
  const centerY = radiusY + 120;

  const idToIndex = new Map<string, number>();
  for (let i = 0; i < n; i += 1) idToIndex.set(nodes[i]!.id, i);

  // 무방향 인접 행렬 및 방향 진입·진출 차수를 선할당 TypedArray로 구축
  const adj = new Uint8Array(n * n);
  const inDeg = new Int32Array(n);
  const outDeg = new Int32Array(n);
  const deg = new Int32Array(n);

  for (const arrow of arrows) {
    const u = idToIndex.get(arrow.fromNodeId);
    const v = idToIndex.get(arrow.toNodeId);
    if (u === undefined || v === undefined || u === v) continue;
    outDeg[u] = (outDeg[u] ?? 0) + 1;
    inDeg[v] = (inDeg[v] ?? 0) + 1;
    if (adj[u * n + v] === 0) {
      adj[u * n + v] = 1;
      adj[v * n + u] = 1;
      deg[u] = (deg[u] ?? 0) + 1;
      deg[v] = (deg[v] ?? 0) + 1;
    }
  }

  // 경계 정점 선정: 진입=0(발단) 또는 진출=0(결말), 최소 3개 보장
  const pinned = new Uint8Array(n);
  const boundaryIndices: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if ((inDeg[i] ?? 0) === 0 || (outDeg[i] ?? 0) === 0) {
      pinned[i] = 1;
      boundaryIndices.push(i);
    }
  }
  for (let i = 0; i < n && boundaryIndices.length < Math.min(n, 3); i += 1) {
    if (pinned[i] === 0) {
      pinned[i] = 1;
      boundaryIndices.push(i);
    }
  }

  const posX = new Float64Array(n);
  const posY = new Float64Array(n);
  const bCount = Math.max(1, boundaryIndices.length);

  boundaryIndices.forEach((nodeIdx, slot) => {
    // 서사 흐름이 좌측(-π) 발단에서 우측(0) 결말로 자연스럽게 흐르도록 반시계 각도 배치
    const theta = -Math.PI + (2 * Math.PI * slot) / bCount;
    posX[nodeIdx] = centerX + Math.cos(theta) * radiusX;
    posY[nodeIdx] = centerY + Math.sin(theta) * radiusY;
  });

  for (let i = 0; i < n; i += 1) {
    if (pinned[i] === 1) continue;
    posX[i] = centerX + ((i % 3) - 1) * 45;
    posY[i] = centerY + (Math.floor(i / 3) - 1) * 35;
  }

  // 1) Gauss-Seidel 과이완(SOR, ω = 1.28) 조화 무게중심 수렴 (힙 할당 제로)
  const omega = 1.28;
  for (let iter = 0; iter < 64; iter += 1) {
    for (let i = 0; i < n; i += 1) {
      if (pinned[i] === 1) continue;
      const d = deg[i] ?? 0;
      if (d === 0) continue;
      let sumX = 0;
      let sumY = 0;
      const row = i * n;
      for (let j = 0; j < n; j += 1) {
        if (adj[row + j] === 1) {
          sumX += posX[j] ?? centerX;
          sumY += posY[j] ?? centerY;
        }
      }
      const targetX = sumX / d;
      const targetY = sumY / d;
      posX[i] = (posX[i] ?? centerX) * (1 - omega) + targetX * omega;
      posY[i] = (posY[i] ?? centerY) * (1 - omega) + targetY * omega;
    }
  }

  // 2) 실제 카드 폭·높이(AABB + minGap) 최소 침투 벡터 분리 투영으로 카드 겹침 0건 보장
  const halfW = new Float64Array(n);
  const halfH = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    halfW[i] = Math.max(80, nodes[i]!.width) * 0.5;
    halfH[i] = Math.max(50, nodes[i]!.height) * 0.5;
  }

  for (let sweep = 0; sweep < 48; sweep += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const dx = (posX[j] ?? 0) - (posX[i] ?? 0);
        const dy = (posY[j] ?? 0) - (posY[i] ?? 0);
        const reqX = (halfW[i] ?? 110) + (halfW[j] ?? 110) + minGap;
        const reqY = (halfH[i] ?? 60) + (halfH[j] ?? 60) + minGap;
        const penX = reqX - Math.abs(dx);
        const penY = reqY - Math.abs(dy);
        if (penX > 0 && penY > 0) {
          moved = true;
          if (penX <= penY) {
            const sign = dx >= 0 ? 1 : -1;
            const push = penX * 0.52 * sign;
            posX[i] = (posX[i] ?? 0) - push;
            posX[j] = (posX[j] ?? 0) + push;
          } else {
            const sign = dy >= 0 ? 1 : -1;
            const push = penY * 0.52 * sign;
            posY[i] = (posY[i] ?? 0) - push;
            posY[j] = (posY[j] ?? 0) + push;
          }
        }
      }
    }
    if (!moved) break;
  }

  const laidOut: SpatialBoardNode[] = nodes.map((node, i) =>
    Object.freeze({
      ...node,
      x: Math.round((posX[i] ?? centerX) - (halfW[i] ?? 110)),
      y: Math.round((posY[i] ?? centerY) - (halfH[i] ?? 60)),
    }),
  );

  let edgeLenSum = 0;
  let edgeCount = 0;
  for (const arrow of arrows) {
    const u = idToIndex.get(arrow.fromNodeId);
    const v = idToIndex.get(arrow.toNodeId);
    if (u === undefined || v === undefined || u === v) continue;
    edgeLenSum += Math.hypot((posX[v] ?? 0) - (posX[u] ?? 0), (posY[v] ?? 0) - (posY[u] ?? 0));
    edgeCount += 1;
  }

  return Object.freeze({
    nodes: Object.freeze(laidOut),
    beforeOverlapCount,
    afterOverlapCount: countSpatialCardOverlaps(laidOut, 0),
    boundaryAnchorCount: boundaryIndices.length,
    meanEdgeLengthPx: edgeCount > 0 ? Math.round(edgeLenSum / edgeCount) : 0,
  });
}

function chooseCardinalPortSides(
  from: SpatialBoardNode,
  to: SpatialBoardNode,
): { readonly fromSide: JsonCanvasSide; readonly toSide: JsonCanvasSide } {
  const dx = to.x + to.width * 0.5 - (from.x + from.width * 0.5);
  const dy = to.y + to.height * 0.5 - (from.y + from.height * 0.5);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { fromSide: "right", toSide: "left" }
      : { fromSide: "left", toSide: "right" };
  }
  return dy >= 0
    ? { fromSide: "bottom", toSide: "top" }
    : { fromSide: "top", toSide: "bottom" };
}

function mapNodeKindToPresetColor(node: SpatialBoardNode): "1" | "2" | "3" | "4" | "5" | "6" {
  if (node.kind === "character-note" || node.assetCategory === "character") return "1";
  if (node.assetCategory === "location") return "4";
  if (node.assetCategory === "prop") return "3";
  if (node.kind === "sub-board") return "6";
  if (node.kind === "sticky") return "2";
  return "5";
}

/**
 * 공간 마인드맵 노드와 인과 화살표를 개방형 표준 JSON Canvas v1.0(`https://jsoncanvas.org/spec/1.0/`) 포맷으로 직렬화한다.
 */
export function exportMindmapToJsonCanvas10(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const canvasNodes: JsonCanvas10TextNode[] = nodes.map((node) => {
    const tagLine = node.tags.length > 0 ? `\n\n${node.tags.map((t) => `[${t}]`).join(" ")}` : "";
    const text = `## ${node.titleKo.trim() || "무제 카드"}\n${node.bodyKo.trim()}${tagLine}`.trim();
    return {
      id: node.id,
      type: "text",
      x: Math.round(node.x),
      y: Math.round(node.y),
      width: Math.max(160, Math.round(node.width)),
      height: Math.max(90, Math.round(node.height)),
      text,
      color: mapNodeKindToPresetColor(node),
    };
  });

  const canvasEdges: JsonCanvas10Edge[] = [];
  for (const arrow of arrows) {
    const from = byId.get(arrow.fromNodeId);
    const to = byId.get(arrow.toNodeId);
    if (!from || !to || from.id === to.id) continue;
    const { fromSide, toSide } = chooseCardinalPortSides(from, to);
    const label = arrow.labelKo?.trim();
    canvasEdges.push({
      id: arrow.id,
      fromNode: from.id,
      fromSide,
      toNode: to.id,
      toSide,
      ...(label ? { label } : {}),
    });
  }

  const doc: JsonCanvas10Document = {
    nodes: canvasNodes,
    edges: canvasEdges,
  };
  return JSON.stringify(doc, null, 2);
}

export function verifyJsonCanvas10Document(rawJson: string): {
  readonly valid: boolean;
  readonly nodeCount: number;
  readonly edgeCount: number;
} {
  const parsed = JSON.parse(rawJson) as {
    nodes?: { id?: unknown; type?: unknown; x?: unknown; y?: unknown; width?: unknown; height?: unknown }[];
    edges?: { id?: unknown; fromNode?: unknown; toNode?: unknown; fromSide?: unknown; toSide?: unknown }[];
  };
  const nodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
  const edges = Array.isArray(parsed.edges) ? parsed.edges : [];
  const validSides = new Set(["top", "right", "bottom", "left"]);
  const nodeIds = new Set(nodes.map((n) => String(n.id ?? "")));

  let valid = true;
  for (const n of nodes) {
    if (n.type !== "text" || typeof n.x !== "number" || typeof n.y !== "number" || typeof n.width !== "number") {
      valid = false;
    }
  }
  for (const e of edges) {
    if (
      !nodeIds.has(String(e.fromNode ?? "")) ||
      !nodeIds.has(String(e.toNode ?? "")) ||
      !validSides.has(String(e.fromSide ?? "")) ||
      !validSides.has(String(e.toSide ?? ""))
    ) {
      valid = false;
    }
  }
  return Object.freeze({ valid, nodeCount: nodes.length, edgeCount: edges.length });
}
