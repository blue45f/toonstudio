/**
 * 구조 지도 — 기획·콘티 단계에서 작품 구조를 노드로 펼치는 편집 화면.
 *
 * - 왼쪽 작품에서 오른쪽으로 회차·장면이 뻗는다. 노드를 눌러 고르고,
 *   아래 편집 칸에서 제목·메모·종류·상태를 바꾼다.
 * - 드래그로 옮기고, "자동 배치"로 가지 모양을 다시 잡는다.
 * - 개요 텍스트·JSON으로 내보내고 가져올 수 있고, 장면은 회차 컷 목록으로 본다.
 * - 저장은 호출자가 정한다. storageKey를 주면 이 기기에만 저장한다.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { StoryStructureMapChangePreview } from "./StoryStructureMapChangePreview";
import { StoryStructureMapMoveBranch } from "./StoryStructureMapMoveBranch";
import {
  ArrowDown,
  ArrowUp,
  Braces,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  LayoutGrid,
  Link2,
  ListTree,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import {
  addStoryMapNode,
  addStoryMapRelation,
  createStoryStructureMap,
  defaultChildKind,
  moveStoryMapNode,
  removeStoryMapNode,
  removeStoryMapRelation,
  reorderStoryMapNode,
  storyMapNodeById,
  toggleStoryMapCollapsed,
  updateStoryMapNode,
  STORY_MAP_KIND_LABELS,
  STORY_MAP_STATUS_LABELS,
  type StoryMapNodeColor,
  type StoryMapNodeKind,
  type StoryMapNodeStatus,
  type StoryStructureMap,
} from "./story-structure-map-model";
import {
  applyStoryMapAutoLayout,
  layoutStoryStructureMap,
  storyMapEdgePath,
  storyMapRelationPath,
} from "./story-structure-map-layout";
import {
  outlineToStoryMap,
  parseStoryStructureMap,
  serializeStoryStructureMap,
  storyMapToEpisodeCuts,
  storyMapToOutline,
} from "./story-structure-map-io";
import {
  loadStoryStructureMap,
  saveStoryStructureMap,
} from "./story-structure-map-storage";

export interface StudioStoryStructureMapProps {
  readonly value?: StoryStructureMap;
  readonly onChange?: (next: StoryStructureMap) => void;
  /** 주면 이 기기(localStorage)에 저장하고 다음에 이어서 연다. */
  readonly storageKey?: string;
  /** 검토·게스트 역할이면 편집을 막고 열람만 허용한다. */
  readonly readOnly?: boolean;
  readonly initialTitle?: string;
}

const COLOR_TOKEN: Readonly<Record<StoryMapNodeColor, string>> = {
  slate: "var(--color-fg-3)",
  rose: "var(--color-bad)",
  amber: "var(--color-warn)",
  emerald: "var(--color-good)",
  sky: "var(--color-cool)",
  violet: "var(--color-accent)",
};

const COLOR_LABELS: Readonly<Record<StoryMapNodeColor, string>> = {
  slate: "회색",
  rose: "분홍",
  amber: "주황",
  emerald: "초록",
  sky: "하늘",
  violet: "보라",
};

const KIND_ORDER: readonly StoryMapNodeKind[] = [
  "work",
  "episode",
  "scene",
  "character",
  "place",
  "memo",
];
const STATUS_ORDER: readonly StoryMapNodeStatus[] = ["idea", "draft", "fixed"];
const COLOR_ORDER: readonly StoryMapNodeColor[] = [
  "slate",
  "rose",
  "amber",
  "emerald",
  "sky",
  "violet",
];

const toolbarButtonClass =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm text-fg";
const fieldClass =
  "min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg";

interface PendingMapChange {
  readonly kind: "delete" | "import" | "move";
  readonly before: StoryStructureMap;
  readonly after: StoryStructureMap;
  readonly restoreSelection: string | null;
  readonly nextSelection: string | null;
}

export function StudioStoryStructureMap({
  value,
  onChange,
  storageKey,
  readOnly = false,
  initialTitle = "새 작품",
}: StudioStoryStructureMapProps): React.ReactElement {
  const [internal, setInternal] = useState<StoryStructureMap>(() => {
    if (storageKey) {
      const saved = loadStoryStructureMap(storageKey);
      if (saved) return saved;
    }
    return createStoryStructureMap(initialTitle);
  });
  const map = value ?? internal;
  const [selectedId, setSelectedId] = useState<string | null>(
    () => map.nodes[0]?.id ?? null,
  );
  const [panel, setPanel] = useState<"none" | "io" | "cuts">("none");
  const [ioText, setIoText] = useState("");
  const [ioMessage, setIoMessage] = useState("");
  const [pendingEdit, setPendingEdit] = useState<PendingMapChange | null>(null);
  const [revertible, setRevertible] = useState<PendingMapChange | null>(null);
  const [editMessage, setEditMessage] = useState("");
  const editMessageRef = useRef<HTMLParagraphElement>(null);
  const undoEditRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (editMessage) (undoEditRef.current ?? editMessageRef.current)?.focus();
  }, [editMessage]);
  const [relationTarget, setRelationTarget] = useState("");
  const [relationLabel, setRelationLabel] = useState("");
  const counterRef = useRef(0);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    nodeX: number;
    nodeY: number;
  } | null>(null);

  const layout = useMemo(() => layoutStoryStructureMap(map), [map]);
  const placedById = useMemo(
    () => new Map(layout.placed.map((entry) => [entry.node.id, entry])),
    [layout],
  );
  const selected = selectedId ? storyMapNodeById(map, selectedId) : null;
  const sceneCount = map.nodes.filter((node) => node.kind === "scene").length;

  const commit = (next: StoryStructureMap): void => {
    if (readOnly || next === map) return;
    setPendingEdit(null);
    setRevertible(null);
    setEditMessage("");
    if (value === undefined) setInternal(next);
    if (storageKey) saveStoryStructureMap(storageKey, next);
    onChange?.(next);
  };

  const nextId = (prefix: string): string => {
    counterRef.current += 1;
    return `${prefix}-${Date.now().toString(36)}-${counterRef.current}`;
  };

  const addChild = (): void => {
    if (!selected) return;
    const id = nextId("node");
    const kind = defaultChildKind(selected.kind);
    commit(
      addStoryMapNode(map, {
        id,
        parentId: selected.id,
        kind,
        title: `새 ${STORY_MAP_KIND_LABELS[kind]}`,
      }),
    );
    setSelectedId(id);
  };

  const addSibling = (): void => {
    if (!selected) return;
    const id = nextId("node");
    commit(
      addStoryMapNode(map, {
        id,
        parentId: selected.parentId,
        kind: selected.kind,
        title: `새 ${STORY_MAP_KIND_LABELS[selected.kind]}`,
      }),
    );
    setSelectedId(id);
  };

  const previewDelete = (): void => {
    if (!selected || readOnly) return;
    const after = removeStoryMapNode(map, selected.id);
    if (after === map) return;
    setEditMessage("");
    setPendingEdit({ kind: "delete", before: map, after, restoreSelection: selected.id, nextSelection: selected.parentId });
  };

  const previewImport = (): void => {
    if (readOnly) return;
    setPendingEdit(null);
    const trimmed = ioText.trim();
    const parsed = trimmed.startsWith("{")
      ? parseStoryStructureMap(trimmed)
      : outlineToStoryMap(trimmed, nextId("node"));
    if (!parsed) {
      setIoMessage("읽을 수 없어요. 개요나 JSON 형식을 확인해 주세요.");
      return;
    }
    setIoMessage("");
    setEditMessage("");
    setPendingEdit({ kind: "import", before: map, after: parsed, restoreSelection: selectedId, nextSelection: parsed.nodes[0]?.id ?? null });
  };

  const confirmEdit = (): void => {
    if (!pendingEdit || readOnly) return;
    if (map !== pendingEdit.before) {
      setPendingEdit(null);
      setEditMessage("저장본이 바뀌었어요. 현재 구조에서 다시 미리보기를 열어 주세요.");
      return;
    }
    commit(pendingEdit.after);
    setSelectedId(pendingEdit.nextSelection);
    setRelationTarget("");
    setRevertible(pendingEdit);
    setEditMessage(pendingEdit.kind === "delete" ? "가지를 삭제했어요." : `노드 ${pendingEdit.after.nodes.length}개를 가져왔어요.`);
  };

  const revertEdit = (): void => {
    if (!revertible || map !== revertible.after || readOnly) return;
    commit(revertible.before);
    setSelectedId(revertible.restoreSelection);
    setRelationTarget("");
    setEditMessage("직전 변경을 되돌렸어요.");
  };

  const addRelation = (): void => {
    if (!selected || !relationTarget) return;
    const next = addStoryMapRelation(map, {
      id: nextId("rel"),
      fromId: selected.id,
      toId: relationTarget,
      label: relationLabel.trim(),
    });
    if (next === map) {
      setIoMessage("이미 이어진 노드예요.");
      return;
    }
    commit(next);
    setRelationLabel("");
  };

  const selectedRelations = selected
    ? map.relations.filter(
        (relation) => relation.fromId === selected.id || relation.toId === selected.id,
      )
    : [];
  const relationChoices = selected
    ? map.nodes.filter((node) => node.id !== selected.id)
    : [];

  return (
    <section aria-label="구조 지도" className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold text-fg">구조 지도</h2>
        <span className="text-sm text-fg-3">
          노드 {map.nodes.length} · 장면 {sceneCount} · 연결 {map.relations.length}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          className={toolbarButtonClass}
          onClick={() => commit(applyStoryMapAutoLayout(map))}
        >
          <LayoutGrid className="size-4" aria-hidden /> 자동 배치
        </button>
        <button
          type="button"
          className={toolbarButtonClass}
          aria-pressed={panel === "cuts"}
          onClick={() => setPanel(panel === "cuts" ? "none" : "cuts")}
        >
          <Clapperboard className="size-4" aria-hidden /> 컷 목록
        </button>
        <button
          type="button"
          className={toolbarButtonClass}
          aria-pressed={panel === "io"}
          onClick={() => {
            setPendingEdit(null);
            setPanel(panel === "io" ? "none" : "io");
            setIoText(storyMapToOutline(map));
            setIoMessage("");
          }}
        >
          <ListTree className="size-4" aria-hidden /> 개요·가져오기
        </button>
      </header>
      {editMessage ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p ref={editMessageRef} role="status" tabIndex={-1}>{editMessage}</p>
          {revertible?.after === map && !readOnly ? (
            <button type="button" className={toolbarButtonClass} ref={undoEditRef} onClick={revertEdit}>직전 변경 되돌리기</button>
          ) : null}
        </div>
      ) : null}

      <div className="overflow-auto rounded-xl border border-line bg-canvas">
        <div
          className="relative"
          style={{ width: layout.width + 48, height: layout.height + 48, minHeight: 240 }}
        >
          <svg
            className="absolute inset-0"
            width={layout.width + 48}
            height={layout.height + 48}
            aria-hidden
          >
            <g transform="translate(24 24)">
              {layout.placed.map((entry) => {
                if (!entry.node.parentId) return null;
                const parent = placedById.get(entry.node.parentId);
                if (!parent) return null;
                return (
                  <path
                    key={`edge-${entry.node.id}`}
                    d={storyMapEdgePath(parent, entry, layout.nodeWidth, layout.nodeHeight)}
                    fill="none"
                    stroke="var(--color-line)"
                    strokeWidth={2}
                  />
                );
              })}
              {map.relations.map((relation) => {
                const from = placedById.get(relation.fromId);
                const to = placedById.get(relation.toId);
                if (!from || !to) return null;
                return (
                  <g key={relation.id}>
                    <path
                      d={storyMapRelationPath(from, to, layout.nodeWidth, layout.nodeHeight)}
                      fill="none"
                      stroke="var(--color-warn)"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                    />
                    {relation.label ? (
                      <text
                        x={(from.x + to.x) / 2 + layout.nodeWidth / 2}
                        y={(from.y + to.y) / 2}
                        textAnchor="middle"
                        fontSize={12}
                        fill="var(--color-fg-2)"
                      >
                        {relation.label}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          </svg>

          {layout.placed.map((entry) => {
            const node = entry.node;
            const isSelected = node.id === selectedId;
            return (
              <article
                key={node.id}
                className="absolute flex items-stretch overflow-hidden rounded-xl border-2 bg-card shadow-sm"
                style={{
                  left: entry.x + 24,
                  top: entry.y + 24,
                  width: layout.nodeWidth,
                  height: layout.nodeHeight,
                  borderTopColor: isSelected ? COLOR_TOKEN[node.color] : "var(--color-line)",
                  borderRightColor: isSelected ? COLOR_TOKEN[node.color] : "var(--color-line)",
                  borderBottomColor: isSelected ? COLOR_TOKEN[node.color] : "var(--color-line)",
                  borderLeftWidth: 6,
                  borderLeftColor: COLOR_TOKEN[node.color],
                  touchAction: "none",
                }}
                onPointerDown={(event) => {
                  if ((event.target as HTMLElement).closest("button")) return;
                  setSelectedId(node.id);
                  dragRef.current = {
                    id: node.id,
                    startX: event.clientX,
                    startY: event.clientY,
                    nodeX: entry.x,
                    nodeY: entry.y,
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  const drag = dragRef.current;
                  if (!drag || drag.id !== node.id) return;
                  commit(
                    moveStoryMapNode(
                      map,
                      node.id,
                      Math.max(0, drag.nodeX + event.clientX - drag.startX),
                      Math.max(0, drag.nodeY + event.clientY - drag.startY),
                    ),
                  );
                }}
                onPointerUp={() => {
                  dragRef.current = null;
                }}
              >
                <button
                  type="button"
                  className="min-h-11 flex-1 px-2.5 text-left"
                  aria-pressed={isSelected}
                  aria-label={`${STORY_MAP_KIND_LABELS[node.kind]} ${node.title || "제목 없음"}`}
                  onClick={() => setSelectedId(node.id)}
                >
                  <span className="block truncate text-sm font-medium text-fg">
                    {node.title || "(제목 없음)"}
                  </span>
                  <span className="block text-xs text-fg-3">
                    {STORY_MAP_KIND_LABELS[node.kind]} · {STORY_MAP_STATUS_LABELS[node.status]}
                    {entry.childCount > 0 ? ` · 아래 ${entry.childCount}` : ""}
                  </span>
                </button>
                {entry.childCount > 0 ? (
                  <button
                    type="button"
                    className="flex min-h-11 w-11 items-center justify-center text-fg-2"
                    aria-label={node.collapsed ? `${node.title} 펼치기` : `${node.title} 접기`}
                    aria-expanded={!node.collapsed}
                    onClick={() => commit(toggleStoryMapCollapsed(map, node.id))}
                  >
                    {node.collapsed ? (
                      <ChevronRight className="size-5" aria-hidden />
                    ) : (
                      <ChevronDown className="size-5" aria-hidden />
                    )}
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>

      {selected ? (
        <div className="grid gap-3 rounded-xl border border-line bg-panel p-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-fg-2">
            제목
            <input
              className={fieldClass}
              value={selected.title}
              onChange={(event) =>
                commit(updateStoryMapNode(map, selected.id, { title: event.target.value }))
              }
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm text-fg-2">
              종류
              <select
                className={fieldClass}
                value={selected.kind}
                onChange={(event) =>
                  commit(
                    updateStoryMapNode(map, selected.id, {
                      kind: event.target.value as StoryMapNodeKind,
                    }),
                  )
                }
              >
                {KIND_ORDER.map((kind) => (
                  <option key={kind} value={kind}>
                    {STORY_MAP_KIND_LABELS[kind]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-2">
              상태
              <select
                className={fieldClass}
                value={selected.status}
                onChange={(event) =>
                  commit(
                    updateStoryMapNode(map, selected.id, {
                      status: event.target.value as StoryMapNodeStatus,
                    }),
                  )
                }
              >
                {STATUS_ORDER.map((status) => (
                  <option key={status} value={status}>
                    {STORY_MAP_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm text-fg-2 sm:col-span-2">
            메모
            <textarea
              className={`${fieldClass} py-2`}
              rows={2}
              value={selected.memo}
              onChange={(event) =>
                commit(updateStoryMapNode(map, selected.id, { memo: event.target.value }))
              }
            />
          </label>
          <div className="flex items-center gap-1.5" role="group" aria-label="노드 색">
            {COLOR_ORDER.map((color) => (
              <button
                key={color}
                type="button"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg"
                aria-label={`${COLOR_LABELS[color]} 색`}
                aria-pressed={selected.color === color}
                onClick={() => commit(updateStoryMapNode(map, selected.id, { color }))}
              >
                <span
                  className="block size-6 rounded-full"
                  style={{
                    backgroundColor: COLOR_TOKEN[color],
                    outline: selected.color === color ? "2px solid currentColor" : "none",
                    outlineOffset: 2,
                  }}
                />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={toolbarButtonClass} onClick={addChild}>
              <Plus className="size-4" aria-hidden /> 자식 추가
            </button>
            <button type="button" className={toolbarButtonClass} onClick={addSibling}>
              <Plus className="size-4" aria-hidden /> 형제 추가
            </button>
            <button
              type="button"
              className={toolbarButtonClass}
              aria-label="형제 위로"
              onClick={() => commit(reorderStoryMapNode(map, selected.id, -1))}
            >
              <ArrowUp className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className={toolbarButtonClass}
              aria-label="형제 아래로"
              onClick={() => commit(reorderStoryMapNode(map, selected.id, 1))}
            >
              <ArrowDown className="size-4" aria-hidden />
            </button>
            <button type="button" className={toolbarButtonClass} onClick={previewDelete}>
              <Trash2 className="size-4" aria-hidden /> 삭제
            </button>
          </div>
          {pendingEdit?.kind === "delete" && pendingEdit.restoreSelection === selected.id && !readOnly ? (
            <div className="sm:col-span-2">
              <StoryStructureMapChangePreview
                text={`‘${selected.title}’ 가지의 노드 ${pendingEdit.before.nodes.length - pendingEdit.after.nodes.length}개와 연결 ${pendingEdit.before.relations.length - pendingEdit.after.relations.length}개를 삭제해요.`}
                actionLabel="가지 삭제" onConfirm={confirmEdit} onCancel={() => setPendingEdit(null)}
              />
            </div>
          ) : null}
          <StoryStructureMapMoveBranch key={selected.id} map={map} node={selected} readOnly={readOnly}
            onMove={(next, destination) => {
              commit(next);
              setRevertible({ kind: "move", before: map, after: next, restoreSelection: selected.id, nextSelection: selected.id });
              setEditMessage(`‘${destination}’ 아래로 가지를 옮겼어요.`);
            }} />
          <div className="grid gap-2 sm:col-span-2 sm:grid-cols-[1fr_1fr_auto]">
            <label className="flex flex-col gap-1 text-sm text-fg-2">
              연결할 노드
              <select
                className={fieldClass}
                value={relationTarget}
                onChange={(event) => setRelationTarget(event.target.value)}
              >
                <option value="">고르세요</option>
                {relationChoices.map((node) => (
                  <option key={node.id} value={node.id}>
                    {STORY_MAP_KIND_LABELS[node.kind]} · {node.title || "(제목 없음)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-2">
              연결 이름
              <input
                className={fieldClass}
                value={relationLabel}
                placeholder="예: 복선 회수"
                onChange={(event) => setRelationLabel(event.target.value)}
              />
            </label>
            <button
              type="button"
              className={`${toolbarButtonClass} self-end`}
              disabled={!relationTarget}
              onClick={addRelation}
            >
              <Link2 className="size-4" aria-hidden /> 연결 추가
            </button>
          </div>
          {selectedRelations.length > 0 ? (
            <ul className="flex flex-col gap-1 sm:col-span-2">
              {selectedRelations.map((relation) => {
                const otherId =
                  relation.fromId === selected.id ? relation.toId : relation.fromId;
                const other = storyMapNodeById(map, otherId);
                return (
                  <li key={relation.id} className="flex items-center gap-2 text-sm text-fg-2">
                    <Link2 className="size-4" aria-hidden />
                    <span className="flex-1">
                      {other?.title || "(제목 없음)"}
                      {relation.label ? ` · ${relation.label}` : ""}
                    </span>
                    <button
                      type="button"
                      className="flex min-h-11 min-w-11 items-center justify-center"
                      aria-label={`${other?.title ?? ""} 연결 지우기`}
                      onClick={() => commit(removeStoryMapRelation(map, relation.id))}
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-fg-3">노드를 눌러 고르면 여기서 고칠 수 있어요.</p>
      )}

      {panel === "cuts" ? (
        <div className="rounded-xl border border-line bg-panel p-3" aria-label="회차 컷 목록">
          {storyMapToEpisodeCuts(map).map((group) => (
            <div key={group.episodeId ?? "loose"} className="mb-3 last:mb-0">
              <h3 className="text-sm font-semibold text-fg">
                {group.episodeTitle} · 컷 {group.cuts.length}
              </h3>
              {group.cuts.length === 0 ? (
                <p className="text-sm text-fg-3">아직 장면이 없어요.</p>
              ) : (
                <ol className="mt-1 flex flex-col gap-1">
                  {group.cuts.map((cut) => (
                    <li key={cut.sceneId} className="text-sm text-fg-2">
                      <span className="font-medium text-fg">
                        {cut.order}. {cut.title}
                      </span>
                      {cut.characters.length > 0 ? ` · 인물 ${cut.characters.join(", ")}` : ""}
                      {cut.places.length > 0 ? ` · 장소 ${cut.places.join(", ")}` : ""}
                      {cut.memo ? <span className="block whitespace-pre-line">{cut.memo}</span> : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </div>
      ) : null}

      {panel === "io" ? (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3">
          <label className="flex flex-col gap-1 text-sm text-fg-2">
            개요 또는 JSON
            <textarea
              className={`${fieldClass} py-2 font-mono`}
              rows={10}
              value={ioText}
              onChange={(event) => { setIoText(event.target.value); setPendingEdit(null); }}
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className={toolbarButtonClass}
              onClick={() => { setIoText(storyMapToOutline(map)); setPendingEdit(null); }}
            >
              <ListTree className="size-4" aria-hidden /> 개요로 내보내기
            </button>
            <button
              type="button"
              className={toolbarButtonClass}
              onClick={() => { setIoText(serializeStoryStructureMap(map)); setPendingEdit(null); }}
            >
              <Braces className="size-4" aria-hidden /> JSON으로 내보내기
            </button>
            <button type="button" className={toolbarButtonClass} onClick={previewImport}>
              가져오기 미리보기
            </button>
          </div>
          {pendingEdit?.kind === "import" && !readOnly ? (
            <StoryStructureMapChangePreview
              text={`현재 노드 ${pendingEdit.before.nodes.length}개·연결 ${pendingEdit.before.relations.length}개를 가져올 노드 ${pendingEdit.after.nodes.length}개·연결 ${pendingEdit.after.relations.length}개로 바꿔요.`}
              actionLabel="구조 지도 바꾸기" onConfirm={confirmEdit} onCancel={() => setPendingEdit(null)}
            />
          ) : null}
          {ioMessage ? (
            <p role="status" className="text-sm text-fg-2">
              {ioMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
