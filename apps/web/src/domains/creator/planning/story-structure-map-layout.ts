/**
 * 구조 지도 자동 배치 — 보이는 트리를 왼쪽에서 오른쪽으로 펼친다.
 * 잎 노드를 세로로 쌓고, 부모는 자식들의 가운데에 둔다. 순수 함수만 있다.
 */
import {
  storyMapChildren,
  visibleStoryMapNodeIds,
  type StoryMapNode,
  type StoryStructureMap,
} from "./story-structure-map-model";

export interface StoryMapLayoutOptions {
  readonly nodeWidth?: number;
  readonly nodeHeight?: number;
  readonly columnGap?: number;
  readonly rowGap?: number;
}

export interface StoryMapPlacedNode {
  readonly node: StoryMapNode;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly childCount: number;
}

export interface StoryMapLayout {
  readonly placed: readonly StoryMapPlacedNode[];
  readonly width: number;
  readonly height: number;
  readonly nodeWidth: number;
  readonly nodeHeight: number;
}

export const STORY_MAP_NODE_WIDTH = 184;
export const STORY_MAP_NODE_HEIGHT = 56;

export function layoutStoryStructureMap(
  map: StoryStructureMap,
  options: StoryMapLayoutOptions = {},
): StoryMapLayout {
  const nodeWidth = options.nodeWidth ?? STORY_MAP_NODE_WIDTH;
  const nodeHeight = options.nodeHeight ?? STORY_MAP_NODE_HEIGHT;
  const columnGap = options.columnGap ?? 72;
  const rowGap = options.rowGap ?? 18;
  const children = storyMapChildren(map);
  const visible = visibleStoryMapNodeIds(map);
  const placed: StoryMapPlacedNode[] = [];
  let nextRowY = 0;

  const place = (node: StoryMapNode, depth: number): number => {
    const kids = (children.get(node.id) ?? []).filter((kid) => visible.has(kid.id));
    let centerY: number;
    if (kids.length === 0) {
      centerY = nextRowY + nodeHeight / 2;
      nextRowY += nodeHeight + rowGap;
    } else {
      const centers = kids.map((kid) => place(kid, depth + 1));
      const first = centers[0] ?? 0;
      const last = centers[centers.length - 1] ?? first;
      centerY = (first + last) / 2;
    }
    placed.push({
      node,
      x: depth * (nodeWidth + columnGap),
      y: centerY - nodeHeight / 2,
      depth,
      childCount: (children.get(node.id) ?? []).length,
    });
    return centerY;
  };

  for (const root of children.get(null) ?? []) {
    if (visible.has(root.id)) place(root, 0);
  }

  // 수동 좌표가 있는 노드는 그 자리를 지킨다. 캔버스 크기는 둘 다 품는다.
  const resolved = placed.map((entry) => ({
    ...entry,
    x: entry.node.x ?? entry.x,
    y: entry.node.y ?? entry.y,
  }));
  const width =
    resolved.length === 0
      ? nodeWidth
      : Math.max(...resolved.map((entry) => entry.x + nodeWidth), nodeWidth);
  const height =
    resolved.length === 0
      ? nodeHeight
      : Math.max(...resolved.map((entry) => entry.y + nodeHeight), nodeHeight);
  return { placed: resolved, width, height, nodeWidth, nodeHeight };
}

/** 자동 배치 좌표를 노드에 써 넣은 새 지도 (수동 좌표 초기화). */
export function applyStoryMapAutoLayout(
  map: StoryStructureMap,
  options: StoryMapLayoutOptions = {},
): StoryStructureMap {
  const cleared: StoryStructureMap = {
    ...map,
    nodes: map.nodes.map((node) => ({ ...node, x: null, y: null })),
  };
  const layout = layoutStoryStructureMap(cleared, options);
  const positions = new Map(
    layout.placed.map((entry) => [entry.node.id, { x: entry.x, y: entry.y }]),
  );
  return {
    ...cleared,
    nodes: cleared.nodes.map((node) => {
      const position = positions.get(node.id);
      return position ? { ...node, x: Math.round(position.x), y: Math.round(position.y) } : node;
    }),
  };
}

/** 부모 오른쪽 끝에서 자식 왼쪽 끝으로 잇는 완만한 곡선 경로. */
export function storyMapEdgePath(
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
  nodeWidth: number = STORY_MAP_NODE_WIDTH,
  nodeHeight: number = STORY_MAP_NODE_HEIGHT,
): string {
  const startX = from.x + nodeWidth;
  const startY = from.y + nodeHeight / 2;
  const endX = to.x;
  const endY = to.y + nodeHeight / 2;
  const bend = Math.max(24, Math.abs(endX - startX) / 2);
  return `M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`;
}

/** 관계 연결선 — 노드 중심끼리 잇는 곡선. */
export function storyMapRelationPath(
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
  nodeWidth: number = STORY_MAP_NODE_WIDTH,
  nodeHeight: number = STORY_MAP_NODE_HEIGHT,
): string {
  const startX = from.x + nodeWidth / 2;
  const startY = from.y + nodeHeight / 2;
  const endX = to.x + nodeWidth / 2;
  const endY = to.y + nodeHeight / 2;
  const lift = Math.max(32, Math.abs(endX - startX) / 3);
  return `M ${startX} ${startY} C ${startX} ${startY - lift}, ${endX} ${endY - lift}, ${endX} ${endY}`;
}
