/**
 * 구조 지도 내보내기·가져오기 — JSON, 들여쓰기 개요 텍스트, 회차 컷 목록 변환.
 * 전부 순수 함수다. 파일 저장·다운로드는 호출자가 맡는다.
 */
import {
  isStoryMapNodeKind,
  makeStoryMapNode,
  normalizeStoryStructureMap,
  storyMapChildren,
  storyMapDepthFirst,
  STORY_MAP_KIND_LABELS,
  type StoryMapNode,
  type StoryMapNodeKind,
  type StoryStructureMap,
} from "./story-structure-map-model";

export function serializeStoryStructureMap(map: StoryStructureMap): string {
  return JSON.stringify(map, null, 2);
}

/** JSON 문자열을 지도로 읽는다. 깨진 입력이면 null. */
export function parseStoryStructureMap(text: string): StoryStructureMap | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return null;
    const map = normalizeStoryStructureMap(value);
    return map.nodes.length > 0 ? map : null;
  } catch {
    return null;
  }
}

const KIND_BY_LABEL: Readonly<Record<string, StoryMapNodeKind>> = Object.fromEntries(
  Object.entries(STORY_MAP_KIND_LABELS).map(([kind, label]) => [label, kind]),
) as Record<string, StoryMapNodeKind>;

/**
 * 들여쓰기 개요로 내보낸다. 한 줄이 노드 하나다.
 *   - [작품] 제목
 *     - [회차] 1화 — 메모
 */
export function storyMapToOutline(map: StoryStructureMap): string {
  const lines = storyMapDepthFirst(map).map(({ node, depth }) => {
    const memo = node.memo.trim().replace(/\s*\n\s*/g, " ");
    const title = node.title.trim() || "(제목 없음)";
    const suffix = memo ? ` — ${memo}` : "";
    return `${"  ".repeat(depth)}- [${STORY_MAP_KIND_LABELS[node.kind]}] ${title}${suffix}`;
  });
  const relationLines = map.relations.map((relation) => {
    const from = map.nodes.find((node) => node.id === relation.fromId);
    const to = map.nodes.find((node) => node.id === relation.toId);
    if (!from || !to) return null;
    const label = relation.label.trim() ? ` (${relation.label.trim()})` : "";
    return `연결: ${from.title.trim() || "(제목 없음)"} → ${to.title.trim() || "(제목 없음)"}${label}`;
  });
  return [...lines, ...relationLines.filter((line) => line !== null)].join("\n");
}

/**
 * 들여쓰기 개요를 지도로 읽는다. 들여쓰기 2칸이 한 단계다.
 * "- [종류] 제목 — 메모" 형식을 읽고, 종류가 없으면 깊이로 짐작한다
 * (0=작품, 1=회차, 2=장면, 그 아래=메모). "연결:" 줄은 제목으로 이어 붙인다.
 */
export function outlineToStoryMap(
  text: string,
  idPrefix = "node",
): StoryStructureMap | null {
  const nodes: StoryMapNode[] = [];
  const stack: { depth: number; id: string }[] = [];
  const relationSpecs: { fromTitle: string; toTitle: string; label: string }[] = [];
  let counter = 0;

  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!rawLine.trim()) continue;
    const relationMatch = /^연결:\s*(.+?)\s*→\s*(.+?)(?:\s*\(([^)]*)\))?\s*$/.exec(
      rawLine.trim(),
    );
    if (relationMatch) {
      relationSpecs.push({
        fromTitle: (relationMatch[1] ?? "").trim(),
        toTitle: (relationMatch[2] ?? "").trim(),
        label: (relationMatch[3] ?? "").trim(),
      });
      continue;
    }
    const indent = /^(\s*)/.exec(rawLine)?.[1] ?? "";
    const depth = Math.floor(indent.replace(/\t/g, "  ").length / 2);
    let body = rawLine.trim().replace(/^[-*•]\s*/, "");
    let kind: StoryMapNodeKind | null = null;
    const kindMatch = /^\[([^\]]+)\]\s*/.exec(body);
    if (kindMatch) {
      const label = (kindMatch[1] ?? "").trim();
      kind = KIND_BY_LABEL[label] ?? (isStoryMapNodeKind(label) ? label : null);
      body = body.slice(kindMatch[0].length);
    }
    const [titlePart, ...memoParts] = body.split(/\s+—\s+/);
    const title = (titlePart ?? "").trim();
    if (!title) continue;
    while (stack.length > 0 && (stack[stack.length - 1]?.depth ?? 0) >= depth) {
      stack.pop();
    }
    const parentId = stack[stack.length - 1]?.id ?? null;
    counter += 1;
    const id = `${idPrefix}-${counter}`;
    const guessed: StoryMapNodeKind =
      depth === 0 ? "work" : depth === 1 ? "episode" : depth === 2 ? "scene" : "memo";
    nodes.push(
      makeStoryMapNode({
        id,
        parentId,
        kind: kind ?? guessed,
        title,
        memo: memoParts.join(" — ").trim(),
      }),
    );
    stack.push({ depth, id });
  }

  if (nodes.length === 0) return null;
  const byTitle = new Map<string, string>();
  for (const node of nodes) {
    if (!byTitle.has(node.title)) byTitle.set(node.title, node.id);
  }
  const relations = relationSpecs.flatMap((spec, index) => {
    const fromId = byTitle.get(spec.fromTitle);
    const toId = byTitle.get(spec.toTitle);
    if (!fromId || !toId || fromId === toId) return [];
    return [{ id: `${idPrefix}-rel-${index + 1}`, fromId, toId, label: spec.label }];
  });
  return normalizeStoryStructureMap({ version: 1, nodes, relations });
}

export interface StoryMapCut {
  readonly order: number;
  readonly sceneId: string;
  readonly title: string;
  readonly memo: string;
  readonly characters: readonly string[];
  readonly places: readonly string[];
}

export interface StoryMapEpisodeCuts {
  readonly episodeId: string | null;
  readonly episodeTitle: string;
  readonly cuts: readonly StoryMapCut[];
}

/**
 * 장면 노드를 회차별 컷 목록으로 바꾼다.
 * 장면 아래 인물·장소 노드와, 장면에 연결된 인물·장소 노드를 함께 모은다.
 * 장면 아래 메모 노드는 컷 메모 뒤에 붙는다. 접힌 가지도 빠짐없이 센다.
 */
export function storyMapToEpisodeCuts(
  map: StoryStructureMap,
): readonly StoryMapEpisodeCuts[] {
  const children = storyMapChildren(map);
  const byId = new Map(map.nodes.map((node) => [node.id, node]));

  const relatedTitles = (scene: StoryMapNode, kind: StoryMapNodeKind): string[] => {
    const titles: string[] = [];
    const push = (title: string): void => {
      const trimmed = title.trim();
      if (trimmed && !titles.includes(trimmed)) titles.push(trimmed);
    };
    for (const child of children.get(scene.id) ?? []) {
      if (child.kind === kind) push(child.title);
    }
    for (const relation of map.relations) {
      const otherId =
        relation.fromId === scene.id
          ? relation.toId
          : relation.toId === scene.id
            ? relation.fromId
            : null;
      const other = otherId ? byId.get(otherId) : undefined;
      if (other && other.kind === kind) push(other.title);
    }
    return titles;
  };

  const toCut = (scene: StoryMapNode, order: number): StoryMapCut => {
    const memoNotes = (children.get(scene.id) ?? [])
      .filter((child) => child.kind === "memo")
      .map((child) => [child.title.trim(), child.memo.trim()].filter(Boolean).join(": "))
      .filter(Boolean);
    return {
      order,
      sceneId: scene.id,
      title: scene.title.trim() || "(제목 없음)",
      memo: [scene.memo.trim(), ...memoNotes].filter(Boolean).join("\n"),
      characters: relatedTitles(scene, "character"),
      places: relatedTitles(scene, "place"),
    };
  };

  const scenesUnder = (rootId: string): StoryMapNode[] => {
    const found: StoryMapNode[] = [];
    const walk = (id: string): void => {
      for (const child of children.get(id) ?? []) {
        if (child.kind === "scene") found.push(child);
        if (child.kind !== "episode") walk(child.id);
      }
    };
    walk(rootId);
    return found;
  };

  const episodes = map.nodes.filter((node) => node.kind === "episode");
  const grouped: StoryMapEpisodeCuts[] = episodes.map((episode) => ({
    episodeId: episode.id,
    episodeTitle: episode.title.trim() || "(제목 없음)",
    cuts: scenesUnder(episode.id).map((scene, index) => toCut(scene, index + 1)),
  }));

  const claimed = new Set(grouped.flatMap((group) => group.cuts.map((cut) => cut.sceneId)));
  const looseScenes = map.nodes.filter(
    (node) => node.kind === "scene" && !claimed.has(node.id),
  );
  if (looseScenes.length > 0) {
    grouped.push({
      episodeId: null,
      episodeTitle: "회차 없음",
      cuts: looseScenes.map((scene, index) => toCut(scene, index + 1)),
    });
  }
  return grouped;
}
