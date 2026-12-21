/**
 * Sugiyama 무게중심(Barycentric) + 인접 교환(Transpose) 간선 교차 최소화 레이어드 DAG 정렬기 및
 * Mermaid Flowchart(`.mmd`) · OPML 2.0 계층 아웃라인(`.opml`) 표준 상호운용 출고 엔진.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
  SpatialStoryBoardDocument,
} from "../studio-spatial-story-board-canvas";

function ccwOrient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function segmentsProperlyCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const o1 = ccwOrient(ax, ay, bx, by, cx, cy);
  const o2 = ccwOrient(ax, ay, bx, by, dx, dy);
  const o3 = ccwOrient(cx, cy, dx, dy, ax, ay);
  const o4 = ccwOrient(cx, cy, dx, dy, bx, by);
  return ((o1 > 1e-4 && o2 < -1e-4) || (o1 < -1e-4 && o2 > 1e-4)) &&
    ((o3 > 1e-4 && o4 < -1e-4) || (o3 < -1e-4 && o4 > 1e-4));
}

/**
 * 현재 보드의 노드 중심 간 연결 화살표들 사이에서 기하학적으로 교차하는 비인접 간선 쌍의 개수를 정확히 센다.
 */
export function countMindmapEdgeCrossings(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const valid = arrows.flatMap((a) => {
    if (a.fromNodeId === a.toNodeId) return [];
    const u = byId.get(a.fromNodeId);
    const v = byId.get(a.toNodeId);
    if (!u || !v) return [];
    return [
      {
        uId: u.id,
        vId: v.id,
        x1: u.x + u.width * 0.5,
        y1: u.y + u.height * 0.5,
        x2: v.x + v.width * 0.5,
        y2: v.y + v.height * 0.5,
      },
    ];
  });

  let crossings = 0;
  for (let i = 0; i < valid.length; i += 1) {
    const e1 = valid[i]!;
    for (let j = i + 1; j < valid.length; j += 1) {
      const e2 = valid[j]!;
      if (e1.uId === e2.uId || e1.uId === e2.vId || e1.vId === e2.uId || e1.vId === e2.vId) {
        continue;
      }
      if (segmentsProperlyCross(e1.x1, e1.y1, e1.x2, e1.y2, e2.x1, e2.y1, e2.x2, e2.y2)) {
        crossings += 1;
      }
    }
  }
  return crossings;
}

function countBipartiteInversions(
  leftLayer: readonly string[],
  rightLayer: readonly string[],
  adjRightFromLeft: ReadonlyMap<string, readonly string[]>,
): number {
  const rightRank = new Map(rightLayer.map((id, idx) => [id, idx]));
  const edgeTargets: number[] = [];
  for (const u of leftLayer) {
    const nbrs = [...(adjRightFromLeft.get(u) ?? [])]
      .map((v) => rightRank.get(v))
      .filter((r): r is number => r !== undefined)
      .sort((a, b) => a - b);
    for (const r of nbrs) edgeTargets.push(r);
  }
  let inv = 0;
  for (let i = 0; i < edgeTargets.length; i += 1) {
    for (let j = i + 1; j < edgeTargets.length; j += 1) {
      if ((edgeTargets[i] ?? 0) > (edgeTargets[j] ?? 0)) inv += 1;
    }
  }
  return inv;
}

export interface SugiyamaUntangleResult {
  readonly nextBoard: SpatialStoryBoardDocument;
  readonly crossingsBefore: number;
  readonly crossingsAfter: number;
  readonly layerCount: number;
}

/**
 * Sugiyama 레이어 할당 + 8패스 양방향 무게중심(Barycenter) 스윕 + 인접 교환(Transpose) 로컬 탐색으로
 * 마인드맵 화살표 엉킴을 최소화해 좌->우 서사 계층으로 재배치한다.
 */
export function layoutMindmapSugiyamaCrossingMinimized(
  doc: SpatialStoryBoardDocument,
  boardId: string,
): SugiyamaUntangleResult {
  const boardNodes = doc.nodes.filter((n) => n.boardId === boardId);
  const boardArrows = doc.arrows.filter((a) => a.boardId === boardId);
  const crossingsBefore = countMindmapEdgeCrossings(boardNodes, boardArrows);
  if (boardNodes.length <= 1) {
    return { nextBoard: doc, crossingsBefore, crossingsAfter: crossingsBefore, layerCount: boardNodes.length };
  }

  const nodeIdSet = new Set(boardNodes.map((n) => n.id));
  const outAdj = new Map<string, string[]>();
  const inDeg = new Map<string, number>();
  for (const n of boardNodes) {
    outAdj.set(n.id, []);
    inDeg.set(n.id, 0);
  }
  for (const a of boardArrows) {
    if (a.fromNodeId === a.toNodeId) continue;
    if (!nodeIdSet.has(a.fromNodeId) || !nodeIdSet.has(a.toNodeId)) continue;
    outAdj.get(a.fromNodeId)!.push(a.toNodeId);
    inDeg.set(a.toNodeId, (inDeg.get(a.toNodeId) ?? 0) + 1);
  }

  // 1) 순환 안전 위상 정렬 및 최장 경로 계층(Rank) 배정
  const remaining = new Set(boardNodes.map((n) => n.id));
  const topoOrder: string[] = [];
  const workingInDeg = new Map(inDeg);
  while (remaining.size > 0) {
    let pick: string | null = null;
    for (const id of remaining) {
      if ((workingInDeg.get(id) ?? 0) === 0) {
        pick = id;
        break;
      }
    }
    if (!pick) {
      // 순환 존재 시 출차수 최대 노드를 피드백 기점으로 선택
      let bestScore = -Infinity;
      for (const id of remaining) {
        const sc = (outAdj.get(id)?.length ?? 0) - (workingInDeg.get(id) ?? 0);
        if (sc > bestScore) {
          bestScore = sc;
          pick = id;
        }
      }
    }
    const chosen = pick!;
    remaining.delete(chosen);
    topoOrder.push(chosen);
    for (const nxt of outAdj.get(chosen) ?? []) {
      if (remaining.has(nxt)) {
        workingInDeg.set(nxt, Math.max(0, (workingInDeg.get(nxt) ?? 1) - 1));
      }
    }
  }

  const topoIndex = new Map(topoOrder.map((id, idx) => [id, idx]));
  const rankById = new Map<string, number>();
  for (const id of topoOrder) rankById.set(id, 0);

  for (const u of topoOrder) {
    const uIdx = topoIndex.get(u) ?? 0;
    const uRank = rankById.get(u) ?? 0;
    for (const v of outAdj.get(u) ?? []) {
      if ((topoIndex.get(v) ?? 0) > uIdx) {
        rankById.set(v, Math.max(rankById.get(v) ?? 0, uRank + 1));
      }
    }
  }

  const maxRank = Math.max(0, ...rankById.values());
  const layers: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  const nodeById = new Map(boardNodes.map((n) => [n.id, n]));
  for (const id of topoOrder) {
    layers[rankById.get(id) ?? 0]!.push(id);
  }
  // 초기 순서는 기존 y 좌표 보존
  for (const layer of layers) {
    layer.sort((a, b) => (nodeById.get(a)?.y ?? 0) - (nodeById.get(b)?.y ?? 0));
  }

  const predsById = new Map<string, string[]>();
  const succsById = new Map<string, string[]>();
  for (const n of boardNodes) {
    predsById.set(n.id, []);
    succsById.set(n.id, []);
  }
  for (const a of boardArrows) {
    if (!nodeIdSet.has(a.fromNodeId) || !nodeIdSet.has(a.toNodeId) || a.fromNodeId === a.toNodeId) continue;
    const rU = rankById.get(a.fromNodeId) ?? 0;
    const rV = rankById.get(a.toNodeId) ?? 0;
    if (rU < rV) {
      succsById.get(a.fromNodeId)!.push(a.toNodeId);
      predsById.get(a.toNodeId)!.push(a.fromNodeId);
    } else if (rV < rU) {
      succsById.get(a.toNodeId)!.push(a.fromNodeId);
      predsById.get(a.fromNodeId)!.push(a.toNodeId);
    }
  }

  // 2) 8회 양방향 무게중심(Barycenter) 스윕 + 인접 교환(Transpose) 로컬 정제
  for (let sweep = 0; sweep < 8; sweep += 1) {
    if (sweep % 2 === 0) {
      for (let l = 1; l < layers.length; l += 1) {
        const prevPos = new Map(layers[l - 1]!.map((id, idx) => [id, idx]));
        layers[l]!.sort((a, b) => {
          const pa = (predsById.get(a) ?? []).map((p) => prevPos.get(p)).filter((v): v is number => v !== undefined);
          const pb = (predsById.get(b) ?? []).map((p) => prevPos.get(p)).filter((v): v is number => v !== undefined);
          const ba = pa.length > 0 ? pa.reduce((s, v) => s + v, 0) / pa.length : 1e6;
          const bb = pb.length > 0 ? pb.reduce((s, v) => s + v, 0) / pb.length : 1e6;
          return ba - bb;
        });
      }
    } else {
      for (let l = layers.length - 2; l >= 0; l -= 1) {
        const nextPos = new Map(layers[l + 1]!.map((id, idx) => [id, idx]));
        layers[l]!.sort((a, b) => {
          const sa = (succsById.get(a) ?? []).map((p) => nextPos.get(p)).filter((v): v is number => v !== undefined);
          const sb = (succsById.get(b) ?? []).map((p) => nextPos.get(p)).filter((v): v is number => v !== undefined);
          const ba = sa.length > 0 ? sa.reduce((s, v) => s + v, 0) / sa.length : 1e6;
          const bb = sb.length > 0 ? sb.reduce((s, v) => s + v, 0) / sb.length : 1e6;
          return ba - bb;
        });
      }
    }

    // 인접 쌍 교환으로 인접 레이어 간 교차 수 단조 감소
    for (let l = 1; l < layers.length; l += 1) {
      const cur = layers[l]!;
      for (let i = 0; i + 1 < cur.length; i += 1) {
        const before = countBipartiteInversions(layers[l - 1]!, cur, succsById);
        const tmp = cur[i]!;
        cur[i] = cur[i + 1]!;
        cur[i + 1] = tmp;
        const after = countBipartiteInversions(layers[l - 1]!, cur, succsById);
        if (after > before) {
          cur[i + 1] = cur[i]!;
          cur[i] = tmp;
        }
      }
    }
  }

  // 3) 물리 좌표 배치 (가로 레이어 간격 284px, 세로 중앙 정렬 + 충돌 없는 간격)
  const nextPosById = new Map<string, { readonly x: number; readonly y: number }>();
  const maxLayerHeight = Math.max(
    1,
    ...layers.map((layer) =>
      layer.reduce((acc, id) => acc + (nodeById.get(id)?.height ?? 112) + 32, -32),
    ),
  );

  layers.forEach((layer, colIdx) => {
    const x = 40 + colIdx * 284;
    const colH = layer.reduce((acc, id) => acc + (nodeById.get(id)?.height ?? 112) + 32, -32);
    let cursorY = Math.max(36, Math.round(36 + (maxLayerHeight - colH) * 0.5));
    for (const id of layer) {
      const nd = nodeById.get(id)!;
      nextPosById.set(id, { x, y: cursorY });
      cursorY += nd.height + 32;
    }
  });

  const updatedNodes = doc.nodes.map((nd) => {
    if (nd.boardId !== boardId) return nd;
    const pos = nextPosById.get(nd.id);
    return pos ? { ...nd, x: pos.x, y: pos.y } : nd;
  });

  const crossingsAfter = countMindmapEdgeCrossings(
    updatedNodes.filter((n) => n.boardId === boardId),
    boardArrows,
  );
  return {
    nextBoard: { ...doc, nodes: updatedNodes },
    crossingsBefore,
    crossingsAfter,
    layerCount: layers.filter((l) => l.length > 0).length,
  };
}

function escapeMermaidQuotedLabel(raw: string): string {
  return raw.replace(/"/gu, "'").replace(/\r?\n/gu, " ").trim() || "카드";
}

/**
 * 마인드맵 노드·인과 화살표를 Notion · GitHub · Obsidian 호환 표준 Mermaid `flowchart LR` 마크업으로 직렬화한다.
 */
export function exportMindmapToMermaidFlowchart(
  boardTitleKo: string,
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): string {
  const aliasById = new Map(nodes.map((n, idx) => [n.id, `N${idx + 1}`]));
  const lines: string[] = [
    `%% ${escapeMermaidQuotedLabel(boardTitleKo)} — ToonStudio Story Mindmap`,
    "flowchart LR",
  ];
  for (const node of nodes) {
    const alias = aliasById.get(node.id)!;
    const tagSuffix = node.lensTag ? ` (${node.lensTag})` : "";
    const label = escapeMermaidQuotedLabel(`${node.titleKo}${tagSuffix}`);
    lines.push(`  ${alias}["${label}"]`);
  }
  for (const arrow of arrows) {
    const src = aliasById.get(arrow.fromNodeId);
    const dst = aliasById.get(arrow.toNodeId);
    if (!src || !dst) continue;
    const rel = escapeMermaidQuotedLabel(arrow.labelKo ?? "");
    if (rel && rel !== "연결") {
      lines.push(`  ${src} -->|"${rel}"| ${dst}`);
    } else {
      lines.push(`  ${src} --> ${dst}`);
    }
  }
  return lines.join("\n") + "\n";
}

function escapeXmlAttr(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/\r?\n/gu, "&#10;");
}

/**
 * 마인드맵 그래프를 Scrivener · MindNode · OmniOutliner 호환 표준 OPML 2.0 계층 XML(`.opml`)로 직렬화한다.
 */
export function exportMindmapToOpml2Xml(
  boardTitleKo: string,
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): string {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const childrenById = new Map<string, Array<{ readonly toId: string; readonly rel: string }>>();
  const inDeg = new Map<string, number>();
  for (const n of nodes) {
    childrenById.set(n.id, []);
    inDeg.set(n.id, 0);
  }
  for (const a of arrows) {
    if (!nodeById.has(a.fromNodeId) || !nodeById.has(a.toNodeId) || a.fromNodeId === a.toNodeId) continue;
    childrenById.get(a.fromNodeId)!.push({ toId: a.toNodeId, rel: a.labelKo?.trim() || "" });
    inDeg.set(a.toNodeId, (inDeg.get(a.toNodeId) ?? 0) + 1);
  }

  const roots = nodes.filter((n) => (inDeg.get(n.id) ?? 0) === 0);
  const startNodes = roots.length > 0 ? roots : nodes.slice(0, 1);
  const visited = new Set<string>();

  const renderOutline = (node: SpatialBoardNode, relPrefix: string, indent: string): string => {
    const titleText = relPrefix ? `[${relPrefix}] ${node.titleKo}` : node.titleKo;
    const attrs = `text="${escapeXmlAttr(titleText)}" _note="${escapeXmlAttr(node.bodyKo)}" category="${escapeXmlAttr(node.kind)}"`;
    if (visited.has(node.id)) {
      return `${indent}<outline ${attrs} />`;
    }
    visited.add(node.id);
    const kids = (childrenById.get(node.id) ?? []).filter((k) => !visited.has(k.toId));
    if (kids.length === 0) {
      return `${indent}<outline ${attrs} />`;
    }
    const childLines = kids
      .map((k) => {
        const childNode = nodeById.get(k.toId);
        return childNode ? renderOutline(childNode, k.rel, `${indent}  `) : "";
      })
      .filter(Boolean)
      .join("\n");
    return `${indent}<outline ${attrs}>\n${childLines}\n${indent}</outline>`;
  };

  const bodyLines: string[] = [];
  for (const r of startNodes) {
    if (!visited.has(r.id)) bodyLines.push(renderOutline(r, "", "    "));
  }
  for (const leftover of nodes) {
    if (!visited.has(leftover.id)) bodyLines.push(renderOutline(leftover, "", "    "));
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    `    <title>${escapeXmlAttr(boardTitleKo || "스토리 마인드맵")}</title>`,
    "  </head>",
    "  <body>",
    ...bodyLines,
    "  </body>",
    "</opml>",
    "",
  ].join("\n");
}
