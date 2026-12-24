/**
 * 자유 공간 스토리보드 · 마인드맵 가지 확장(빠른 2분기 / 심층 5각도) ·
 * Sugiyama 자동 계층 정렬 · Undo/Redo · 카드 복제 · 시각 이미지 노드 · 일관성 소재 승격 · 양방향 대본/콘티 동기화 뷰.
 */
import { ArrowRight, FolderPlus, Link2, Move, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {
  countNodesInSubtree,
  createNestedSubBoard,
  getBoardBreadcrumbPath,
  resolveQuickArrowGeometryWithLookup,
  snapCardWithElasticGuides,
  type ElasticSnapGuideLine,
  type SpatialBoardNode,
  type SpatialBoardNodeAssetCategory,
  type SpatialBoardNodeKind,
  type SpatialStoryBoardDocument,
} from "../studio-spatial-story-board-canvas";
import { StoryMindmapMinimapAndSearch } from "./StoryMindmapMinimapAndSearch";
import { StudioInfiniteMindmapViewport } from "./StudioInfiniteMindmapViewport";
import { StoryMindmapNodeInspector } from "./StoryMindmapNodeInspector";
import { renderLocalMindmapNodeImageDataUrl } from "./story-local-conti-rasterizer";
import {
  applyMindmapBranchExpansion,
  buildDeterministicExpansionSeeds,
  deleteSpatialMindmapNode,
  requestMindmapBranchExpansionSeeds,
  updateSpatialMindmapNode,
  type MindmapExpandDepth,
  type MindmapExpandDirection,
} from "./story-mindmap-branch-expansion";
import { layoutMindmapSugiyamaCrossingMinimized } from "./story-mindmap-sugiyama-and-interchange";
import {
  autoLayoutSpatialMindmapBoard,
  buildCubicBezierEdgePath,
  compileSpatialMindmapBranchToConti,
  type CompiledMindmapBranchResult,
} from "./studio-infinite-mindmap-engine";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import "./story-beat-story-atelier.css";

export interface PlotrSpatialBoardViewProps {
  readonly document: SpatialStoryBoardDocument;
  readonly worldContext?: string;
  readonly canSyncFromStory?: boolean;
  readonly onChange: (next: SpatialStoryBoardDocument) => void;
  readonly onSyncFromStory?: (activeBoardId: string) => void;
  readonly onPromoteNodeToAsset?: (node: SpatialBoardNode, category: SpatialBoardNodeAssetCategory) => void;
  readonly onCompileBranchToConti?: (compiled: CompiledMindmapBranchResult) => void;
  readonly onOpenSceneCuts?: (sceneId: string) => void;
}

const NODE_KIND_LABELS: Readonly<Record<SpatialBoardNodeKind, string>> = Object.freeze({
  "scene-card": "장면 카드",
  "character-note": "인물 메모",
  "reference-image": "참고 자료",
  "sub-board": "하위 보드",
  sticky: "메모지",
});

const BTN_BASE =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrSpatialBoardView({
  document,
  worldContext = "",
  canSyncFromStory = false,
  onChange,
  onSyncFromStory,
  onPromoteNodeToAsset,
  onCompileBranchToConti,
  onOpenSceneCuts,
}: PlotrSpatialBoardViewProps) {
  const [activeBoardId, setActiveBoardId] = useState<string>(document.rootBoardId);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeGuides, setActiveGuides] = useState<readonly ElasticSnapGuideLine[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newKind, setNewKind] = useState<Exclude<SpatialBoardNodeKind, "sub-board">>("scene-card");
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<readonly SpatialStoryBoardDocument[]>([]);
  const [redoStack, setRedoStack] = useState<readonly SpatialStoryBoardDocument[]>([]);
  const [expandBusy, setExpandBusy] = useState(false);
  const expandAbortRef = useRef<AbortController | null>(null);
  const latestDocRef = useRef(document);
  latestDocRef.current = document;

  useEffect(() => () => {
    expandAbortRef.current?.abort();
    expandAbortRef.current = null;
  }, []);

  const [preview, setPreview] = useState<{
    result: CompiledMindmapBranchResult;
    document: SpatialStoryBoardDocument;
    boardId: string;
    nodeId: string | null;
  } | null>(null);
  const dragNodeRef = useRef<{
    readonly pointerId: number;
    readonly nodeId: string;
    readonly startClientX: number;
    readonly startClientY: number;
    readonly originX: number;
    readonly originY: number;
    readonly zoom: number;
    readonly source: SpatialStoryBoardDocument;
    position: { x: number; y: number } | null;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    nodeId: string;
    source: SpatialStoryBoardDocument;
    x: number;
    y: number;
  } | null>(null);

  const idCounterRef = useRef(1);
  const nextLocalId = (prefix: string) => {
    const used = new Set([
      ...latestDocRef.current.nodes.map((node) => node.id),
      ...latestDocRef.current.arrows.map((arrow) => arrow.id),
      ...Object.keys(latestDocRef.current.boards),
    ]);
    let id = `${prefix}-${idCounterRef.current++}`;
    while (used.has(id)) id = `${prefix}-${idCounterRef.current++}`;
    return id;
  };

  const commitWithUndo = (nextDoc: SpatialStoryBoardDocument, recordHistory = true) => {
    if (recordHistory) {
      setUndoStack((prev) => [...prev.slice(-29), latestDocRef.current]);
      setRedoStack([]);
    }
    onChange(nextDoc);
  };

  const handleUndo = () => {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-29), latestDocRef.current]);
    onChange(previous);
    setStatusNote("직전 마인드맵 편집을 되돌렸어요.");
  };

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-29), latestDocRef.current]);
    onChange(next);
    setStatusNote("되돌린 마인드맵 편집을 다시 적용했어요.");
  };

  const safeBoardId = document.boards[activeBoardId] ? activeBoardId : document.rootBoardId;
  const breadcrumbs = useMemo(() => getBoardBreadcrumbPath(document, safeBoardId), [document, safeBoardId]);
  const boardNodes = useMemo(() => document.nodes.filter((n) => n.boardId === safeBoardId), [document.nodes, safeBoardId]);
  const boardArrows = useMemo(() => document.arrows.filter((a) => a.boardId === safeBoardId), [document.arrows, safeBoardId]);
  const displayedNodes = useMemo(() => {
    if (dragPreview?.source !== document) return boardNodes;
    return boardNodes.map((node) => node.id === dragPreview.nodeId
      ? { ...node, x: dragPreview.x, y: dragPreview.y }
      : node);
  }, [boardNodes, document, dragPreview]);
  const resolvedArrows = useMemo(() => {
    const byId = new Map(displayedNodes.map((node) => [node.id, node]));
    return boardArrows.flatMap((arrow) => {
      const geom = resolveQuickArrowGeometryWithLookup(arrow, (id) => byId.get(id));
      return geom ? [{ arrow, geom }] : [];
    });
  }, [boardArrows, displayedNodes]);
  const subtreeCount = useMemo(() => countNodesInSubtree(document, safeBoardId), [document, safeBoardId]);
  const selectedNode = boardNodes.find((n) => n.id === selectedNodeId) ?? boardNodes[0] ?? null;
  const matchedNodeIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set(boardNodes.filter((n) => `${n.titleKo} ${n.bodyKo} ${n.lensTag ?? ""} ${n.tags.join(" ")}`.toLowerCase().includes(q)).map((n) => n.id));
  }, [boardNodes, searchQuery]);
  const handleUpdateArrowLabel = (arrowId: string, labelKo: string) => {
    commitWithUndo({
      ...latestDocRef.current,
      arrows: latestDocRef.current.arrows.map((a) => (a.id === arrowId ? { ...a, labelKo } : a)),
    });
    setStatusNote(resolveJosa(`연결선 인과 관계를 '${labelKo}'(으)로 설정했어요.`));
  };

  const handleDuplicateNode = (source: SpatialBoardNode) => {
    if (source.kind === "sub-board") return;
    const dupId = nextLocalId("snode-dup");
    const created: SpatialBoardNode = {
      ...source,
      id: dupId,
      titleKo: `${source.titleKo} (사본)`,
      x: source.x + 36,
      y: source.y + 36,
    };
    commitWithUndo({ ...latestDocRef.current, nodes: [...latestDocRef.current.nodes, created] });
    setSelectedNodeId(dupId);
    setStatusNote(`'${source.titleKo}' 카드를 복제했어요.`);
  };

  const handleAutoLayout = () => {
    commitWithUndo(autoLayoutSpatialMindmapBoard(latestDocRef.current, safeBoardId));
    setActiveGuides([]);
    setStatusNote("서사 흐름 순서대로 마인드맵 카드를 겹침 없이 계층 정렬했어요.");
  };

  const handleAddCard = () => {
    const titleKo = newTitle.trim();
    if (!titleKo) return;
    const offset = boardNodes.length;
    const created: SpatialBoardNode = {
      id: nextLocalId("snode"),
      boardId: safeBoardId,
      kind: newKind,
      titleKo,
      bodyKo: newBody.trim() || "자유롭게 배치할 수 있는 스토리 카드",
      x: 36 + (offset % 3) * 256,
      y: 44 + Math.floor(offset / 3) * 144,
      width: 224,
      height: 112,
      tags: [NODE_KIND_LABELS[newKind]],
    };
    commitWithUndo({ ...document, nodes: [...document.nodes, created] });
    setSelectedNodeId(created.id);
    setNewTitle("");
    setNewBody("");
    setStatusNote(`'${titleKo}' 카드를 현재 보드에 놓았어요.`);
  };

  const handleAddSubBoard = () => {
    const titleKo = newTitle.trim() || `새 하위 보드 ${Object.keys(document.boards).length}`;
    const nextDoc = createNestedSubBoard(document, {
      parentBoardId: safeBoardId,
      subBoardId: nextLocalId("sub"),
      portalNodeId: nextLocalId("portal"),
      titleKo,
      summaryKo: newBody.trim() || "눌러서 세부 장면 보드로 들어가기",
      x: 36 + (boardNodes.length % 3) * 256,
      y: 44 + Math.floor(boardNodes.length / 3) * 144,
    });
    commitWithUndo(nextDoc);
    setNewTitle("");
    setNewBody("");
    setStatusNote(resolveJosa(`하위 보드 '${titleKo}'을(를) 만들었어요. 포털 카드를 누르면 바로 들어가요.`));
  };

  const handleNudgeSelected = (dx: number, dy: number) => {
    if (!selectedNode) return;
    const snapped = snapCardWithElasticGuides(
      selectedNode,
      Math.max(12, selectedNode.x + dx),
      Math.max(12, selectedNode.y + dy),
      boardNodes,
      { snapThresholdPx: 14, preferredGapPx: 24 },
    );
    setActiveGuides(snapped.guides);
    commitWithUndo({
      ...document,
      nodes: document.nodes.map((node) => (node.id === selectedNode.id ? { ...node, x: snapped.x, y: snapped.y } : node)),
    });
    if (snapped.snappedX || snapped.snappedY) setStatusNote("인접 카드 간격에 맞춰 탄성 스냅으로 정렬했어요.");
  };

  const handleClickNode = (node: SpatialBoardNode) => {
    if (connectFromId && connectFromId !== node.id) {
      const nextArrow = {
        id: nextLocalId("arrow"),
        boardId: safeBoardId,
        fromNodeId: connectFromId,
        toNodeId: node.id,
        labelKo: "연결",
        curveOffsetPx: -16,
      };
      commitWithUndo({ ...document, arrows: [...document.arrows, nextArrow] });
      setConnectFromId(null);
      setStatusNote("두 카드를 자동 바인딩 화살표로 이었어요.");
      return;
    }
    setSelectedNodeId(node.id);
    setActiveGuides([]);
  };

  const handleExpandBranch = async (
    nodeId: string,
    direction: MindmapExpandDirection,
    depth: MindmapExpandDepth,
    useAi: boolean,
  ) => {
    const anchor = latestDocRef.current.nodes.find((n) => n.id === nodeId);
    if (!anchor || expandBusy) return;

    if (!useAi) {
      const seeds = buildDeterministicExpansionSeeds(anchor, depth);
      const expanded = applyMindmapBranchExpansion(latestDocRef.current, {
        anchorNodeId: anchor.id,
        direction,
        seeds,
        idPrefix: nextLocalId("mm-exp"),
      });
      commitWithUndo(expanded.nextBoard);
      setStatusNote(
        depth === "deep"
          ? `'${anchor.titleKo}'에서 5각도 직교 서사 가지를 뻗었어요.`
          : `'${anchor.titleKo}'에서 후속 가지 ${expanded.addedNodeIds.length}개를 뻗었어요.`,
      );
      return;
    }

    expandAbortRef.current?.abort();
    const controller = new AbortController();
    expandAbortRef.current = controller;
    setExpandBusy(true);
    try {
      const seeds = await requestMindmapBranchExpansionSeeds(anchor, depth, worldContext, controller.signal);
      if (controller.signal.aborted) return;
      const expanded = applyMindmapBranchExpansion(latestDocRef.current, {
        anchorNodeId: anchor.id,
        direction,
        seeds,
        idPrefix: nextLocalId("mm-ai"),
      });
      commitWithUndo(expanded.nextBoard);
      setStatusNote(`'${anchor.titleKo}'에서 브레인스토밍 가지 ${expanded.addedNodeIds.length}개를 생성했어요.`);
    } catch {
      if (!controller.signal.aborted) setStatusNote("가지 확장에 실패했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      if (expandAbortRef.current === controller) {
        expandAbortRef.current = null;
        setExpandBusy(false);
      }
    }
  };

  const handleCompileSelectedBranch = () => {
    const compiled = compileSpatialMindmapBranchToConti({
      nodes: boardNodes,
      arrows: boardArrows,
      selectedNodeId: selectedNode?.id ?? null,
    });
    setPreview({ result: compiled, document, boardId: activeBoardId, nodeId: selectedNode?.id ?? null });
    setStatusNote(compiled.summaryKo);
  };

  const handleNodePointerDown = (
    event: PointerEvent<HTMLDivElement>,
    node: SpatialBoardNode,
    zoom: number,
  ) => {
    if (!event.isPrimary || event.button !== 0 || dragNodeRef.current) return;
    if (event.pointerType === "touch" && !(event.target instanceof Element && event.target.closest("[data-spatial-drag-handle]"))) return;
    dragNodeRef.current = {
      pointerId: event.pointerId,
      nodeId: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: node.x,
      originY: node.y,
      zoom,
      source: document,
      position: null,
    };
  };

  const handleNodePointerMove = (event: PointerEvent<HTMLDivElement>, node: SpatialBoardNode) => {
    const drag = dragNodeRef.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.nodeId !== node.id || drag.source !== document) return;
    const dx = (event.clientX - drag.startClientX) / Math.max(0.25, drag.zoom);
    const dy = (event.clientY - drag.startClientY) / Math.max(0.25, drag.zoom);
    if (!drag.position) {
      if (Math.hypot(dx, dy) <= 3) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Capture may be unavailable during synthetic input or cancellation.
      }
    }
    const snapped = snapCardWithElasticGuides(
      node,
      Math.max(12, Math.round(drag.originX + dx)),
      Math.max(12, Math.round(drag.originY + dy)),
      boardNodes.filter((n) => n.id !== node.id),
      { snapThresholdPx: 14, preferredGapPx: 24 },
    );
    drag.position = { x: snapped.x, y: snapped.y };
    setActiveGuides(snapped.guides);
    setDragPreview({ nodeId: node.id, source: document, x: snapped.x, y: snapped.y });
  };

  const endNodeDrag = (event: PointerEvent<HTMLDivElement>, node: SpatialBoardNode, apply: boolean) => {
    const drag = dragNodeRef.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.nodeId !== node.id) return;
    dragNodeRef.current = null;
    setDragPreview(null);
    setActiveGuides([]);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const position = drag.position;
    if (!apply || drag.source !== document || !position || (position.x === drag.originX && position.y === drag.originY)) return;
    commitWithUndo({
      ...document,
      nodes: document.nodes.map((item) => item.id === node.id ? { ...item, ...position } : item),
    });
    setSelectedNodeId(node.id);
    setStatusNote(`"${node.titleKo}" 노드를 새 위치로 옮겼어요.`);
  };

  const stageWidth = Math.max(760, ...displayedNodes.map((n) => n.x + n.width + 80));
  const stageHeight = Math.max(400, ...displayedNodes.map((n) => n.y + n.height + 80));

  const boardSectionRef = useRef<HTMLElement>(null);
  const keyActionRef = useRef<(event: KeyboardEvent) => void>(() => {});
  keyActionRef.current = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
      event.preventDefault();
      handleRedo();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d" && selectedNode) {
      event.preventDefault();
      handleDuplicateNode(selectedNode);
      return;
    }
    if (event.key === "Escape") {
      if (connectFromId) {
        event.preventDefault();
        setConnectFromId(null);
        setStatusNote("화살표 연결 모드를 취소했어요.");
      } else if (preview) {
        event.preventDefault();
        setPreview(null);
      }
      return;
    }
    if (!selectedNode) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      commitWithUndo(deleteSpatialMindmapNode(latestDocRef.current, selectedNode.id));
      setSelectedNodeId(null);
      setStatusNote("선택한 마인드맵 카드와 연결 화살표를 지웠어요.");
      return;
    }
    const step = event.shiftKey ? 48 : 20;
    if (event.key === "ArrowLeft") { event.preventDefault(); handleNudgeSelected(-step, 0); }
    else if (event.key === "ArrowRight") { event.preventDefault(); handleNudgeSelected(step, 0); }
    else if (event.key === "ArrowUp") { event.preventDefault(); handleNudgeSelected(0, -step); }
    else if (event.key === "ArrowDown") { event.preventDefault(); handleNudgeSelected(0, step); }
  };
  useEffect(() => {
    const el = boardSectionRef.current;
    if (!el) return;
    const listener = (e: KeyboardEvent) => keyActionRef.current(e);
    el.addEventListener("keydown", listener);
    return () => el.removeEventListener("keydown", listener);
  }, []);

  return (
    <section
      ref={boardSectionRef}
      aria-label="자유 공간 스토리보드"
      data-testid="plotr-spatial-board-view"
      className="space-y-3 rounded-xl border border-line bg-panel p-4 text-fg [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <nav aria-label="서브보드 경로" className="flex flex-wrap items-center gap-1 text-xs">
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb.id} className="inline-flex items-center gap-1">
                {idx > 0 ? <ArrowRight className="size-3 text-fg-3" aria-hidden="true" /> : null}
                <button
                  type="button"
                  onClick={() => {
                    setActiveBoardId(crumb.id);
                    setSelectedNodeId(null);
                    setConnectFromId(null);
                  }}
                  className={`min-h-11 rounded-lg px-2 text-xs font-semibold ${
                    crumb.id === safeBoardId ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-raised hover:text-fg"
                  }`}
                >
                  {crumb.titleKo}
                </button>
              </span>
            ))}
          </nav>
          <p className="mt-0.5 text-xs text-fg-2 tabular-nums">
            현재 보드 카드 {boardNodes.length}장 · 하위 포함 총 {subtreeCount}장 · 화살표 {resolvedArrows.length}개
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenSceneCuts && selectedNode?.kind === "scene-card" ? (
            <button type="button" className={`${BTN_BASE} border-line bg-card text-fg hover:bg-raised`} onClick={() => onOpenSceneCuts(selectedNode.id)}>
              <ArrowRight size={14} aria-hidden="true" /> 이 장면의 컷 작업 열기
            </button>
          ) : null}
          <button
            type="button"
            disabled={!selectedNode}
            title={!selectedNode ? "먼저 연결을 시작할 카드를 선택해 주세요" : undefined}
            onClick={() => setConnectFromId((prev) => (prev === selectedNode?.id ? null : (selectedNode?.id ?? null)))}
            className={`${BTN_BASE} ${connectFromId ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:bg-raised"} disabled:opacity-40`}
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            <span>{connectFromId ? "연결할 대상 카드 클릭" : "화살표로 카드 잇기"}</span>
          </button>
        </div>
      </header>

      <div className="grid gap-2 rounded-xl border border-line bg-card p-3 sm:grid-cols-[9rem_1fr_1fr_auto]">
        <select
          aria-label="공간 카드 종류"
          value={newKind}
          onChange={(e) => setNewKind(e.target.value as Exclude<SpatialBoardNodeKind, "sub-board">)}
          className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg"
        >
          <option value="scene-card">장면 카드</option>
          <option value="character-note">인물 메모</option>
          <option value="reference-image">참고 자료</option>
          <option value="sticky">메모지</option>
        </select>
        <input
          type="text"
          value={newTitle}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && newTitle.trim()) handleAddCard();
          }}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="카드 제목 (예: 옥상 대치 구도)"
          aria-label="공간 카드 제목"
          className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
        />
        <input
          type="text"
          value={newBody}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && newTitle.trim()) handleAddCard();
          }}
          onChange={(e) => setNewBody(e.target.value)}
          placeholder="한 줄 메모 (선택)"
          aria-label="공간 카드 내용"
          className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
        />
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={handleAddCard}
            disabled={!newTitle.trim()}
            title={!newTitle.trim() ? "카드 제목을 먼저 입력해 주세요" : undefined}
            className={`${BTN_BASE} border-accent bg-accent text-on-accent disabled:opacity-40`}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>카드 놓기</span>
          </button>
          <button type="button" onClick={handleAddSubBoard} className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised`}>
            <FolderPlus className="size-3.5" aria-hidden="true" />
            <span>하위 보드</span>
          </button>
        </div>
      </div>

      <StoryMindmapNodeInspector
        selectedNode={selectedNode}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        canSyncFromStory={canSyncFromStory}
        expandBusy={expandBusy}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onDuplicateNode={handleDuplicateNode}
        onSyncFromStory={
          onSyncFromStory
            ? () => {
                setUndoStack((prev) => [...prev.slice(-29), latestDocRef.current]);
                setRedoStack([]);
                onSyncFromStory(safeBoardId);
                setStatusNote("현재 대본·컷·소재 구조로 마인드맵을 자동 배치했어요.");
              }
            : undefined
        }
        onUpdateNode={(nodeId, patch) => commitWithUndo(updateSpatialMindmapNode(latestDocRef.current, nodeId, patch))}
        onDeleteNode={(nodeId) => {
          commitWithUndo(deleteSpatialMindmapNode(latestDocRef.current, nodeId));
          setSelectedNodeId(null);
          setStatusNote("선택한 마인드맵 카드와 연결 화살표를 지웠어요.");
        }}
        onExpandBranch={(nodeId, dir, depth, useAi) => { void handleExpandBranch(nodeId, dir, depth, useAi); }}
        onRenderLocalImage={(node) => {
          const url = renderLocalMindmapNodeImageDataUrl({ titleKo: node.titleKo, bodyKo: node.bodyKo });
          commitWithUndo(updateSpatialMindmapNode(latestDocRef.current, node.id, { imageDataUrl: url }));
          setStatusNote(`'${node.titleKo}' 카드에 로컬 비주얼 썸네일을 생성했어요.`);
        }}
        onPromoteToAsset={
          onPromoteNodeToAsset
            ? (node, category) => {
                onPromoteNodeToAsset(node, category);
                setStatusNote(`'${node.titleKo}' 카드를 일관성 소재 줄에 등록했어요.`);
              }
            : undefined
        }
      />

      <StoryMindmapMinimapAndSearch
        boardTitleKo={breadcrumbs[breadcrumbs.length - 1]?.titleKo ?? "스토리 마인드맵"}
        nodes={boardNodes}
        arrows={boardArrows}
        selectedNodeId={selectedNode?.id ?? null}
        searchQuery={searchQuery}
        matchedNodeIds={matchedNodeIds}
        stageWidth={stageWidth}
        stageHeight={stageHeight}
        onSearchQueryChange={setSearchQuery}
        onSelectNode={setSelectedNodeId}
        onUpdateArrowLabel={handleUpdateArrowLabel}
        onUntangleCrossings={() => {
          const res = layoutMindmapSugiyamaCrossingMinimized(latestDocRef.current, safeBoardId);
          commitWithUndo(res.nextBoard);
          setActiveGuides([]);
          setStatusNote(`화살표 교차를 ${res.crossingsBefore}건에서 ${res.crossingsAfter}건으로 줄여 ${res.layerCount}단 계층으로 정렬했어요.`);
        }}
      />

      {statusNote ? <p role="status" aria-live="polite" className="text-xs text-fg-2">{statusNote}</p> : null}

      {selectedNode ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-fg">
            <Move className="size-3.5 text-accent" aria-hidden="true" />
            <span>선택: {selectedNode.titleKo}</span>
          </span>
          <span className="tabular-nums text-fg-3">({Math.round(selectedNode.x)}, {Math.round(selectedNode.y)})</span>
          <div className="ml-auto flex flex-wrap gap-1">
            {([["왼쪽 이동", -32, 0], ["오른쪽 이동", 32, 0], ["위로 이동", 0, -28], ["아래 이동", 0, 28]] as const).map(([lbl, dx, dy]) => (
              <button key={lbl} type="button" onClick={() => handleNudgeSelected(dx, dy)} className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised`}>{lbl}</button>
            ))}
          </div>
        </div>
      ) : null}

      <StudioInfiniteMindmapViewport
        stageWidth={stageWidth}
        stageHeight={stageHeight}
        nodes={boardNodes}
        selectedNodeTitle={selectedNode?.titleKo ?? null}
        nodeCount={boardNodes.length}
        onAutoLayout={handleAutoLayout}
        onCompileToConti={handleCompileSelectedBranch}
      >
        {(viewport) => (
          <>
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
              {activeGuides.map((g, idx) => g.axis === "x" ? (
                <line key={`gx-${idx}`} x1={g.positionPx} y1={0} x2={g.positionPx} y2={stageHeight} stroke="var(--color-accent)" strokeDasharray="4 4" strokeWidth={1.5} />
              ) : (
                <line key={`gy-${idx}`} x1={0} y1={g.positionPx} x2={stageWidth} y2={g.positionPx} stroke="var(--color-accent)" strokeDasharray="4 4" strokeWidth={1.5} />
              ))}
              {resolvedArrows.map(({ arrow, geom }) => {
                if (!geom) return null;
                const bezier = buildCubicBezierEdgePath(geom.start, geom.end, arrow.curveOffsetPx ?? 0);
                const lbl = (arrow.labelKo ?? "").trim();
                const pillW = Math.max(36, lbl.length * 10 + 12);
                return (
                  <g key={arrow.id}>
                    <path data-testid={`mindmap-bezier-edge-${arrow.id}`} d={bezier.pathD} fill="none" stroke="var(--color-accent)" strokeWidth={2} />
                    <circle cx={geom.end[0]} cy={geom.end[1]} r={4} fill="var(--color-accent)" />
                    {lbl ? (
                      <g transform={`translate(${bezier.midX} ${bezier.midY})`}>
                        <rect x={-pillW / 2} y={-9} width={pillW} height={18} rx={5} fill="var(--color-card)" stroke="var(--color-line)" strokeWidth={1} />
                        <text y={3.5} textAnchor="middle" fill="var(--color-fg-2)" fontSize={9.5} fontWeight={600}>{lbl}</text>
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </svg>

            {displayedNodes.map((node) => {
              const isSelected = selectedNode?.id === node.id;
              const isConnectSource = connectFromId === node.id;
              const isSearchMatch = matchedNodeIds.has(node.id);
              return (
                <div
                  key={node.id}
                  data-testid={`spatial-node-${node.id}`}
                  data-mindmap-interactive="true"
                  onPointerDown={(e) => handleNodePointerDown(e, node, viewport.zoom)}
                  onPointerMove={(e) => handleNodePointerMove(e, node)}
                  onPointerUp={(e) => endNodeDrag(e, node, true)}
                  onPointerCancel={(e) => endNodeDrag(e, node, false)}
                  onPointerLeave={(e) => {
                    if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) endNodeDrag(e, node, false);
                  }}
                  onLostPointerCapture={(e) => { if (e.target === e.currentTarget) endNodeDrag(e, node, false); }}
                  style={{ left: `${node.x}px`, top: `${node.y}px`, width: `${node.width}px`, minHeight: `${node.height}px` }}
                  className={`absolute flex cursor-move flex-col justify-between rounded-xl border p-2.5 text-left ${
                    isConnectSource
                      ? "border-cool bg-cool/10"
                      : isSelected
                        ? "border-accent bg-raised shadow-[inset_3px_0_0_var(--color-accent)]"
                        : isSearchMatch
                          ? "border-accent/70 bg-accent-soft"
                          : "border-line bg-card"
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleClickNode(node)}
                    className="min-h-11 w-full pr-11 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-accent">{NODE_KIND_LABELS[node.kind]}</span>
                      {node.lensTag ? <span className="truncate text-xs text-fg-3">{node.lensTag}</span> : null}
                    </div>
                    {node.imageDataUrl ? (
                      <img src={node.imageDataUrl} alt={`${node.titleKo} 노드 이미지`} className="mt-1.5 h-20 w-full rounded-lg border border-line object-cover" />
                    ) : null}
                    <h4 className="mt-1 text-xs font-bold text-fg">{node.titleKo}</h4>
                    <p className="mt-1 line-clamp-2 text-xs text-fg-2">{node.bodyKo}</p>
                  </button>
                  <span
                    aria-hidden="true"
                    data-spatial-drag-handle="true"
                    className="absolute right-0.5 top-0.5 grid size-11 touch-none cursor-grab place-items-center text-fg-2 active:cursor-grabbing"
                  >
                    <Move size={16} />
                  </span>
                  {node.kind === "sub-board" && node.targetSubBoardId ? (
                    <button
                      type="button"
                      data-testid={`open-subboard-${node.targetSubBoardId}`}
                      onClick={() => {
                        setActiveBoardId(node.targetSubBoardId!);
                        setSelectedNodeId(null);
                      }}
                      className={`${BTN_BASE} mt-2 w-full border-accent/40 bg-accent-soft text-accent`}
                    >
                      하위 보드 열기
                    </button>
                  ) : null}
                </div>
              );
            })}
          </>
        )}
      </StudioInfiniteMindmapViewport>

      {preview ? (
        <div data-testid="mindmap-compiled-preview" className="space-y-1.5 rounded-xl border border-line bg-card p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-fg">
            <span>
              대본 미리보기 · {preview.result.cutCount}컷
              {preview.result.extractedAssets.length > 0 ? ` · 소재 ${preview.result.extractedAssets.length}건` : ""}
            </span>
            <button type="button" onClick={() => setPreview(null)} className="min-h-11 rounded-md border border-line bg-panel px-2 text-xs text-fg-2">
              미리보기 접기
            </button>
          </div>
          <pre className="whitespace-pre-wrap break-words rounded-lg border border-line bg-panel p-2 text-xs text-fg-2">{preview.result.compiledScript}</pre>
          {onCompileBranchToConti && preview.result.cutCount > 0 ? (
            preview.document !== document || preview.boardId !== activeBoardId || preview.nodeId !== (selectedNode?.id ?? null) ? (
              <p role="status" className="text-fg-2">보드나 선택한 카드가 바뀌었어요. 적용하려면 미리보기를 다시 만들어 주세요.</p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-fg-2">이 초안을 적용하면 작업실의 대본과 컷 구성이 바뀝니다.</p>
                <button
                  type="button"
                  className={`${BTN_BASE} border-accent bg-accent text-on-accent`}
                  onClick={() => {
                    setPreview(null);
                    onCompileBranchToConti(preview.result);
                  }}
                >
                  이 초안을 대본·콘티에 적용
                </button>
              </div>
            )
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default PlotrSpatialBoardView;
