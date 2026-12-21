/**
 * 마인드맵 선택 카드 3축 극적 갈등(욕망 · 치명적 결함 · 아이러니 반전) 설정 보강기 &
 * 순환 안전 BFS 스패닝 트리 기반 표준 OPML 2.0(`<opml version="2.0">`, `.opml`) 계층 아웃라인 컴파일러.
 *
 * - 선할당 `Int32Array` BFS 큐와 `Uint8Array` 방문 비트셋으로 순환 화살표가 있는 보드에서도 무한 루프 없이 계층 트리를 추출한다.
 */
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";

export interface DramaticCardSynthesisResult {
  readonly enrichedBodyKo: string;
  readonly axes: {
    readonly desireKo: string;
    readonly flawOrSecretKo: string;
    readonly twistTriggerKo: string;
  };
}

export interface OpmlCompileSummary {
  readonly opmlXml: string;
  readonly exportedNodeCount: number;
  readonly maxDepth: number;
}

function escapeXmlAttr(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/\r?\n/gu, " ");
}

/**
 * 선택된 마인드맵 카드의 분류(`kind` · `assetCategory` · `tags`)와 제목에 맞춰
 * 기존 사용자 메모를 보존한 3축 극적 갈등(욕망·약점·반전 트리거) 기획 명세를 합성한다.
 */
export function synthesizeDramaticConflictCardBody(
  node: SpatialBoardNode,
): DramaticCardSynthesisResult {
  const title = node.titleKo.trim() || "핵심 요소";
  const isCharacter =
    node.kind === "character-note" || node.assetCategory === "character";
  const isLocation = node.assetCategory === "location";
  const isProp = node.assetCategory === "prop";

  let desireKo: string;
  let flawOrSecretKo: string;
  let twistTriggerKo: string;

  if (isCharacter) {
    desireKo = `${title}의 표면 목표: 잃어버린 주도권과 명예를 이번 사건 안에 되찾으려 해요`;
    flawOrSecretKo = `숨긴 아킬레스건: 가장 신뢰하는 동맹에게도 말 못 할 과거의 대가가 묶여 있어요`;
    twistTriggerKo = `반전 격발점: 목표를 달성하는 순간 지켜야 할 사람의 비밀과 정면 충돌해요`;
  } else if (isLocation) {
    desireKo = `${title}의 공간 기능: 인물들이 퇴로 없이 마주치도록 동선을 압축해요`;
    flawOrSecretKo = `환경 제약: 시야 사각지대와 시간 제한이 동시에 작동해 고립감을 높여요`;
    twistTriggerKo = `연출 전환점: 조명이 바뀌는 순간 숨겨진 흔적이 드러나며 국면이 뒤집혀요`;
  } else if (isProp) {
    desireKo = `${title}의 서사 역할: 소유자의 진짜 의도와 신분을 증명하는 물증이에요`;
    flawOrSecretKo = `사용 대가: 결정적 순간 단 한 번만 온전히 작동하거나 흔적을 남겨요`;
    twistTriggerKo = `회수 후크: 전반부에 스치듯 등장한 뒤 클라이맥스 알리바이를 깨뜨려요`;
  } else {
    desireKo = `${title} 장면 목표: 인물의 선택으로 이전 상태로 돌아갈 수 없는 다리를 건너요`;
    flawOrSecretKo = `내재 갈등: 표면 대화와 실제 속내가 어긋나며 긴장 낙차를 만들어요`;
    twistTriggerKo = `클리프행어: 해결된 줄 알았던 단서가 더 큰 진실의 입구였음이 밝혀져요`;
  }

  const existing = node.bodyKo.trim();
  const structuredSuffix = `[욕망] ${desireKo} / [약점] ${flawOrSecretKo} / [반전] ${twistTriggerKo}`;
  const enrichedBodyKo = existing.includes("[욕망]")
    ? existing
    : existing
      ? `${existing} · ${structuredSuffix}`
      : structuredSuffix;

  return {
    enrichedBodyKo,
    axes: {
      desireKo,
      flawOrSecretKo,
      twistTriggerKo,
    },
  };
}

/**
 * 선택된 루트 노드(또는 전체 보드 포레스트)로부터 OPML 2.0 표준 계층 아웃라인 XML을 생성한다.
 */
export function compileMindmapOpml20Xml(options: {
  readonly documentTitle: string;
  readonly nodes: readonly SpatialBoardNode[];
  readonly arrows: readonly SpatialQuickArrow[];
  readonly rootNodeId?: string;
}): OpmlCompileSummary {
  const { documentTitle, nodes, arrows, rootNodeId } = options;
  const n = nodes.length;
  if (n === 0) {
    const emptyXml = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<opml version="2.0">`,
      `  <head><title>${escapeXmlAttr(documentTitle || "스토리 마인드맵")}</title></head>`,
      `  <body />`,
      `</opml>`,
    ].join("\n");
    return { opmlXml: emptyXml, exportedNodeCount: 0, maxDepth: 0 };
  }

  const indexById = new Map<string, number>();
  nodes.forEach((node, idx) => indexById.set(node.id, idx));

  const adj: number[][] = Array.from({ length: n }, () => []);
  const inDegree = new Int32Array(n);
  for (const arrow of arrows) {
    const u = indexById.get(arrow.fromNodeId);
    const v = indexById.get(arrow.toNodeId);
    if (u !== undefined && v !== undefined && u !== v) {
      adj[u]!.push(v);
      inDegree[v] = (inDegree[v] ?? 0) + 1;
    }
  }

  // 선할당 방문 비트셋(Uint8Array) 및 부모-자식 스패닝 트리 구성
  const visited = new Uint8Array(n);
  const treeChildren: number[][] = Array.from({ length: n }, () => []);
  const bfsQueue = new Int32Array(n);
  const depthBuf = new Int32Array(n);
  const roots: number[] = [];

  const enqueueRootBfs = (startIdx: number) => {
    if (visited[startIdx] === 1) return;
    visited[startIdx] = 1;
    roots.push(startIdx);
    let head = 0;
    let tail = 0;
    bfsQueue[tail] = startIdx;
    depthBuf[startIdx] = 1;
    tail += 1;

    while (head < tail) {
      const curr = bfsQueue[head]!;
      head += 1;
      for (const nxt of adj[curr]!) {
        if (visited[nxt] === 0) {
          visited[nxt] = 1;
          depthBuf[nxt] = (depthBuf[curr] ?? 1) + 1;
          treeChildren[curr]!.push(nxt);
          bfsQueue[tail] = nxt;
          tail += 1;
        }
      }
    }
  };

  if (rootNodeId && indexById.has(rootNodeId)) {
    enqueueRootBfs(indexById.get(rootNodeId)!);
  } else {
    // 진입 차수가 0인 루트들부터 우선 순회한 뒤 잔여 순환 컴포넌트를 포레스트로 수거
    for (let i = 0; i < n; i += 1) {
      if (inDegree[i] === 0) enqueueRootBfs(i);
    }
    for (let i = 0; i < n; i += 1) {
      if (visited[i] === 0) enqueueRootBfs(i);
    }
  }

  let exportedNodeCount = 0;
  let maxDepth = 0;

  const renderOutlineNode = (idx: number, indentSpaces: number): string => {
    exportedNodeCount += 1;
    const d = depthBuf[idx] ?? 1;
    if (d > maxDepth) maxDepth = d;
    const node = nodes[idx]!;
    const pad = " ".repeat(indentSpaces);
    const textAttr = escapeXmlAttr(node.titleKo.trim() || node.id);
    const noteAttr = node.bodyKo.trim() ? ` _note="${escapeXmlAttr(node.bodyKo)}"` : "";
    const catAttr = ` category="${escapeXmlAttr(node.kind)}"`;
    const kids = treeChildren[idx]!;
    if (kids.length === 0) {
      return `${pad}<outline text="${textAttr}"${catAttr}${noteAttr} />`;
    }
    const inner = kids.map((childIdx) => renderOutlineNode(childIdx, indentSpaces + 2)).join("\n");
    return `${pad}<outline text="${textAttr}"${catAttr}${noteAttr}>\n${inner}\n${pad}</outline>`;
  };

  const bodyOutlines = roots.map((r) => renderOutlineNode(r, 4)).join("\n");
  const opmlXml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<opml version="2.0">`,
    `  <head>`,
    `    <title>${escapeXmlAttr(documentTitle || "스토리 마인드맵 아웃라인")}</title>`,
    `    <expansionState>0</expansionState>`,
    `  </head>`,
    `  <body>`,
    bodyOutlines,
    `  </body>`,
    `</opml>`,
  ].join("\n");

  return {
    opmlXml,
    exportedNodeCount,
    maxDepth,
  };
}
