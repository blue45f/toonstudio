/**
 * 구조 지도 — 기획·콘티 단계에서 작품 구조를 노드로 펼치는 편집 모델.
 *
 * 원칙:
 * - 트리(부모-자식)가 뼈대다. 작품 → 회차 → 장면으로 내려가고, 인물·장소·메모는
 *   어느 노드 아래에도 붙을 수 있다.
 * - 트리로 표현 못 하는 관계(복선, 대립 등)는 라벨 있는 연결선으로 따로 둔다.
 * - 모든 연산은 순수 함수다. 입력 지도를 바꾸지 않고 새 지도를 돌려준다.
 * - 저장은 호출자 몫이다. 이 모듈은 직렬화 가능한 데이터만 다룬다.
 */

export type StoryMapNodeKind =
  | "work"
  | "episode"
  | "scene"
  | "character"
  | "place"
  | "memo";

export type StoryMapNodeStatus = "idea" | "draft" | "fixed";

export type StoryMapNodeColor =
  | "slate"
  | "rose"
  | "amber"
  | "emerald"
  | "sky"
  | "violet";

export interface StoryMapNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly kind: StoryMapNodeKind;
  readonly title: string;
  readonly memo: string;
  readonly status: StoryMapNodeStatus;
  readonly color: StoryMapNodeColor;
  /** 수동 배치 좌표. null이면 자동 배치가 정한다. */
  readonly x: number | null;
  readonly y: number | null;
  readonly collapsed: boolean;
}

export interface StoryMapRelation {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly label: string;
}

export interface StoryStructureMap {
  readonly version: 1;
  readonly nodes: readonly StoryMapNode[];
  readonly relations: readonly StoryMapRelation[];
}

export const STORY_MAP_KIND_LABELS: Readonly<Record<StoryMapNodeKind, string>> = {
  work: "작품",
  episode: "회차",
  scene: "장면",
  character: "인물",
  place: "장소",
  memo: "메모",
};

export const STORY_MAP_STATUS_LABELS: Readonly<Record<StoryMapNodeStatus, string>> = {
  idea: "떠올림",
  draft: "다듬는 중",
  fixed: "확정",
};

export const STORY_MAP_KIND_COLORS: Readonly<Record<StoryMapNodeKind, StoryMapNodeColor>> = {
  work: "violet",
  episode: "sky",
  scene: "emerald",
  character: "rose",
  place: "amber",
  memo: "slate",
};

const KINDS: readonly StoryMapNodeKind[] = [
  "work",
  "episode",
  "scene",
  "character",
  "place",
  "memo",
];
const STATUSES: readonly StoryMapNodeStatus[] = ["idea", "draft", "fixed"];
const COLORS: readonly StoryMapNodeColor[] = [
  "slate",
  "rose",
  "amber",
  "emerald",
  "sky",
  "violet",
];

export function isStoryMapNodeKind(value: unknown): value is StoryMapNodeKind {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isStatus(value: unknown): value is StoryMapNodeStatus {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

function isColor(value: unknown): value is StoryMapNodeColor {
  return typeof value === "string" && (COLORS as readonly string[]).includes(value);
}

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}

function cleanCoord(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

/** 자식 종류 기본값 — 작품 아래는 회차, 회차 아래는 장면, 그 아래는 메모. */
export function defaultChildKind(parentKind: StoryMapNodeKind | null): StoryMapNodeKind {
  if (parentKind === "work") return "episode";
  if (parentKind === "episode") return "scene";
  if (parentKind === null) return "work";
  return "memo";
}

export interface NewStoryMapNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly kind?: StoryMapNodeKind;
  readonly title?: string;
  readonly memo?: string;
}

export function makeStoryMapNode(input: NewStoryMapNode): StoryMapNode {
  const kind = input.kind ?? "memo";
  return {
    id: input.id,
    parentId: input.parentId,
    kind,
    title: (input.title ?? "").slice(0, 120),
    memo: (input.memo ?? "").slice(0, 2000),
    status: "idea",
    color: STORY_MAP_KIND_COLORS[kind],
    x: null,
    y: null,
    collapsed: false,
  };
}

/** 작품 1개 + 회차 1개 + 장면 1개로 시작하는 지도. id 접두사는 호출자가 정한다. */
export function createStoryStructureMap(
  workTitle: string,
  idPrefix = "node",
): StoryStructureMap {
  const work = makeStoryMapNode({
    id: `${idPrefix}-work`,
    parentId: null,
    kind: "work",
    title: workTitle.trim() || "새 작품",
  });
  const episode = makeStoryMapNode({
    id: `${idPrefix}-episode-1`,
    parentId: work.id,
    kind: "episode",
    title: "1화",
  });
  const scene = makeStoryMapNode({
    id: `${idPrefix}-scene-1`,
    parentId: episode.id,
    kind: "scene",
    title: "첫 장면",
  });
  return { version: 1, nodes: [work, episode, scene], relations: [] };
}

export function storyMapNodeById(
  map: StoryStructureMap,
  id: string,
): StoryMapNode | null {
  return map.nodes.find((node) => node.id === id) ?? null;
}

/** 부모별 자식 목록. 배열 순서를 형제 순서로 쓴다. */
export function storyMapChildren(
  map: StoryStructureMap,
): ReadonlyMap<string | null, readonly StoryMapNode[]> {
  const grouped = new Map<string | null, StoryMapNode[]>();
  for (const node of map.nodes) {
    const list = grouped.get(node.parentId);
    if (list) list.push(node);
    else grouped.set(node.parentId, [node]);
  }
  return grouped;
}

export function storyMapDescendantIds(
  map: StoryStructureMap,
  id: string,
): ReadonlySet<string> {
  const children = storyMapChildren(map);
  const found = new Set<string>();
  const stack = [...(children.get(id) ?? [])];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || found.has(node.id)) continue;
    found.add(node.id);
    stack.push(...(children.get(node.id) ?? []));
  }
  return found;
}

/** 접힌 노드의 자손을 뺀, 화면에 보이는 노드 id 집합. */
export function visibleStoryMapNodeIds(
  map: StoryStructureMap,
): ReadonlySet<string> {
  const children = storyMapChildren(map);
  const visible = new Set<string>();
  const walk = (nodes: readonly StoryMapNode[]): void => {
    for (const node of nodes) {
      visible.add(node.id);
      if (!node.collapsed) walk(children.get(node.id) ?? []);
    }
  };
  walk(children.get(null) ?? []);
  return visible;
}

/** 깊이 우선 순서(형제 순서 유지)로 노드를 훑는다. 접힌 자손도 포함한다. */
export function storyMapDepthFirst(
  map: StoryStructureMap,
): readonly { readonly node: StoryMapNode; readonly depth: number }[] {
  const children = storyMapChildren(map);
  const rows: { node: StoryMapNode; depth: number }[] = [];
  const walk = (nodes: readonly StoryMapNode[], depth: number): void => {
    for (const node of nodes) {
      rows.push({ node, depth });
      walk(children.get(node.id) ?? [], depth + 1);
    }
  };
  walk(children.get(null) ?? [], 0);
  return rows;
}

export function addStoryMapNode(
  map: StoryStructureMap,
  input: NewStoryMapNode,
): StoryStructureMap {
  if (!input.id || storyMapNodeById(map, input.id)) return map;
  if (input.parentId !== null && !storyMapNodeById(map, input.parentId)) return map;
  const parent = input.parentId ? storyMapNodeById(map, input.parentId) : null;
  const node = makeStoryMapNode({
    ...input,
    kind: input.kind ?? defaultChildKind(parent?.kind ?? null),
  });
  // 부모가 접혀 있으면 펼쳐서 새 노드가 보이게 한다.
  const nodes = map.nodes.map((existing) =>
    existing.id === input.parentId && existing.collapsed
      ? { ...existing, collapsed: false }
      : existing,
  );
  return { ...map, nodes: [...nodes, node] };
}

export type StoryMapNodePatch = Partial<
  Pick<StoryMapNode, "title" | "memo" | "kind" | "status" | "color" | "collapsed">
>;

export function updateStoryMapNode(
  map: StoryStructureMap,
  id: string,
  patch: StoryMapNodePatch,
): StoryStructureMap {
  return {
    ...map,
    nodes: map.nodes.map((node) =>
      node.id === id
        ? {
            ...node,
            ...patch,
            title: (patch.title ?? node.title).slice(0, 120),
            memo: (patch.memo ?? node.memo).slice(0, 2000),
          }
        : node,
    ),
  };
}

/** 노드와 그 자손, 걸린 연결선을 함께 지운다. */
export function removeStoryMapNode(
  map: StoryStructureMap,
  id: string,
): StoryStructureMap {
  if (!storyMapNodeById(map, id)) return map;
  const removed = new Set(storyMapDescendantIds(map, id));
  removed.add(id);
  return {
    ...map,
    nodes: map.nodes.filter((node) => !removed.has(node.id)),
    relations: map.relations.filter(
      (relation) => !removed.has(relation.fromId) && !removed.has(relation.toId),
    ),
  };
}

export function toggleStoryMapCollapsed(
  map: StoryStructureMap,
  id: string,
): StoryStructureMap {
  const node = storyMapNodeById(map, id);
  if (!node) return map;
  return updateStoryMapNode(map, id, { collapsed: !node.collapsed });
}

/** 드래그로 옮긴 좌표를 저장한다. */
export function moveStoryMapNode(
  map: StoryStructureMap,
  id: string,
  x: number,
  y: number,
): StoryStructureMap {
  return {
    ...map,
    nodes: map.nodes.map((node) =>
      node.id === id ? { ...node, x: Math.round(x), y: Math.round(y) } : node,
    ),
  };
}

/** 형제 사이에서 한 칸 위(-1)/아래(1)로 옮긴다. */
export function reorderStoryMapNode(
  map: StoryStructureMap,
  id: string,
  direction: -1 | 1,
): StoryStructureMap {
  const node = storyMapNodeById(map, id);
  if (!node) return map;
  const siblings = map.nodes.filter((entry) => entry.parentId === node.parentId);
  const index = siblings.findIndex((entry) => entry.id === id);
  const target = siblings[index + direction];
  if (!target) return map;
  const nodes = [...map.nodes];
  const from = nodes.findIndex((entry) => entry.id === id);
  const to = nodes.findIndex((entry) => entry.id === target.id);
  const [moved] = nodes.splice(from, 1);
  if (!moved) return map;
  nodes.splice(to, 0, moved);
  return { ...map, nodes };
}

/** 다른 부모 아래로 옮긴다. 자기 자손 아래로는 옮길 수 없다. */
export function reparentStoryMapNode(
  map: StoryStructureMap,
  id: string,
  parentId: string | null,
): StoryStructureMap {
  const node = storyMapNodeById(map, id);
  if (!node || parentId === id) return map;
  if (parentId !== null) {
    if (!storyMapNodeById(map, parentId)) return map;
    if (storyMapDescendantIds(map, id).has(parentId)) return map;
  }
  return {
    ...map,
    nodes: map.nodes.map((entry) =>
      entry.id === id ? { ...entry, parentId, x: null, y: null } : entry,
    ),
  };
}

export function addStoryMapRelation(
  map: StoryStructureMap,
  relation: StoryMapRelation,
): StoryStructureMap {
  if (relation.fromId === relation.toId) return map;
  if (!storyMapNodeById(map, relation.fromId)) return map;
  if (!storyMapNodeById(map, relation.toId)) return map;
  if (map.relations.some((entry) => entry.id === relation.id)) return map;
  const duplicate = map.relations.some(
    (entry) => entry.fromId === relation.fromId && entry.toId === relation.toId,
  );
  if (duplicate) return map;
  return {
    ...map,
    relations: [...map.relations, { ...relation, label: relation.label.slice(0, 60) }],
  };
}

export function updateStoryMapRelationLabel(
  map: StoryStructureMap,
  id: string,
  label: string,
): StoryStructureMap {
  return {
    ...map,
    relations: map.relations.map((relation) =>
      relation.id === id ? { ...relation, label: label.slice(0, 60) } : relation,
    ),
  };
}

export function removeStoryMapRelation(
  map: StoryStructureMap,
  id: string,
): StoryStructureMap {
  return { ...map, relations: map.relations.filter((relation) => relation.id !== id) };
}

/**
 * 외부에서 들어온 값을 안전한 지도로 다듬는다.
 * 중복 id는 뒤엣것을 버리고, 없는 부모는 루트로 올리고, 부모 순환은 끊는다.
 */
export function normalizeStoryStructureMap(value: unknown): StoryStructureMap {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const rawNodes = Array.isArray(record.nodes) ? record.nodes : [];
  const seen = new Set<string>();
  const nodes: StoryMapNode[] = [];
  for (const raw of rawNodes) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as Record<string, unknown>;
    const id = cleanText(entry.id, 120).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const kind = isStoryMapNodeKind(entry.kind) ? entry.kind : "memo";
    nodes.push({
      id,
      parentId:
        typeof entry.parentId === "string" && entry.parentId ? entry.parentId : null,
      kind,
      title: cleanText(entry.title, 120),
      memo: cleanText(entry.memo, 2000),
      status: isStatus(entry.status) ? entry.status : "idea",
      color: isColor(entry.color) ? entry.color : STORY_MAP_KIND_COLORS[kind],
      x: cleanCoord(entry.x),
      y: cleanCoord(entry.y),
      collapsed: entry.collapsed === true,
    });
  }
  const ids = new Set(nodes.map((node) => node.id));
  const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
  const createsCycle = (id: string): boolean => {
    const visited = new Set<string>([id]);
    let cursor = parentOf.get(id) ?? null;
    while (cursor !== null) {
      if (visited.has(cursor)) return true;
      visited.add(cursor);
      cursor = parentOf.get(cursor) ?? null;
    }
    return false;
  };
  const fixedNodes = nodes.map((node) => {
    if (node.parentId === null) return node;
    if (!ids.has(node.parentId) || node.parentId === node.id || createsCycle(node.id)) {
      return { ...node, parentId: null };
    }
    return node;
  });
  const rawRelations = Array.isArray(record.relations) ? record.relations : [];
  const relationIds = new Set<string>();
  const relations: StoryMapRelation[] = [];
  for (const raw of rawRelations) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as Record<string, unknown>;
    const id = cleanText(entry.id, 120).trim();
    const fromId = cleanText(entry.fromId, 120);
    const toId = cleanText(entry.toId, 120);
    if (!id || relationIds.has(id)) continue;
    if (!ids.has(fromId) || !ids.has(toId) || fromId === toId) continue;
    relationIds.add(id);
    relations.push({ id, fromId, toId, label: cleanText(entry.label, 60) });
  }
  return { version: 1, nodes: fixedNodes, relations };
}
