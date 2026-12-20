import { useMemo, useState } from "react";
import {
  reparentStoryMapNode, storyMapDescendantIds, STORY_MAP_KIND_LABELS,
  type StoryMapNode, type StoryStructureMap,
} from "./story-structure-map-model";

export function StoryStructureMapMoveBranch({ node, map, readOnly, onMove }: {
  readonly node: StoryMapNode;
  readonly map: StoryStructureMap;
  readonly readOnly: boolean;
  readonly onMove: (next: StoryStructureMap, destination: string) => void;
}) {
  const [choice, setChoice] = useState<{ source: StoryStructureMap; value: string } | null>(null);
  const descendants = useMemo(() => storyMapDescendantIds(map, node.id), [map, node.id]);
  const destinations = useMemo(() => map.nodes.filter(candidate => candidate.id !== node.id
    && candidate.id !== node.parentId && !descendants.has(candidate.id)), [map, node.id, node.parentId, descendants]);
  const value = choice?.source === map ? choice.value : "";
  const destination = destinations.find(candidate => "node:" + candidate.id === value);

  function move() {
    if (readOnly || (!destination && value !== "root")) return;
    const parentId = destination?.id ?? null;
    if (parentId === node.parentId) return;
    const next = reparentStoryMapNode(map, node.id, parentId);
    if (next === map) return;
    const byId = new Map(map.nodes.map(entry => [entry.id, entry]));
    const reveal = new Set<string>();
    for (let id = parentId; id !== null && !reveal.has(id); id = byId.get(id)?.parentId ?? null) {
      reveal.add(id);
    }
    onMove({
      ...next,
      nodes: next.nodes.map(entry => {
        if (descendants.has(entry.id)) return { ...entry, x: null, y: null };
        if (reveal.has(entry.id) && entry.collapsed) return { ...entry, collapsed: false };
        return entry;
      }),
    }, destination?.title ?? "최상위");
  }

  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-card p-2 sm:col-span-2">
      <label className="grid min-w-0 flex-1 gap-1 text-sm text-fg-2">
        가지를 옮길 위치
        <select className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-fg"
          value={value} disabled={readOnly} onChange={event => setChoice({ source: map, value: event.target.value })}>
          <option value="">위치를 선택해 주세요</option>
          {node.parentId !== null && <option value="root">최상위</option>}
          {destinations.map(candidate => <option key={candidate.id} value={`node:${candidate.id}`}>
            {STORY_MAP_KIND_LABELS[candidate.kind]} · {candidate.title}
          </option>)}
        </select>
      </label>
      <button type="button" disabled={readOnly || (!destination && value !== "root")}
        onClick={move} className="min-h-11 rounded-lg border border-line px-3 text-sm text-fg disabled:opacity-50">
        가지 옮기기
      </button>
      <p className="w-full text-xs text-fg-2">옮긴 가지의 카드 위치는 새 구조에 맞춰 다시 배치돼요. 연결은 유지돼요.</p>
    </div>
  );
}
