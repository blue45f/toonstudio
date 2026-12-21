/**
 * 마인드맵 선택 노드 편집 · 방향성 가지 확장(빠른 2분기 / 심층 5각도) · 복제 · 되돌리기/다시 실행 · 이미지 생성·첨부 · 소재 승격 인스펙터.
 */
import {
  ArrowDownRight,
  ArrowRight,
  BookmarkPlus,
  Copy,
  Download,
  ImagePlus,
  Redo2,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import { useMemo, useRef, useState, type ChangeEvent } from "react";
import type {
  SpatialBoardNode,
  SpatialBoardNodeAssetCategory,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";
import { readStoryImageFileDetails } from "./story-image-raster";
import type { MindmapExpandDepth, MindmapExpandDirection } from "./story-mindmap-branch-expansion";
import {
  auditMindmapMysteryFairPlay,
  exportMindmapMysteryFairPlayMarkdown,
  synthesizeFairPlayClueAndFoilBody,
} from "./story-mindmap-mystery-clue-fairplay-auditor";
import {
  compileMindmapOpml20Xml,
  synthesizeDramaticConflictCardBody,
} from "./story-mindmap-opml-archetype-synthesizer";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

export interface StoryMindmapNodeInspectorProps {
  readonly selectedNode: SpatialBoardNode | null;
  readonly allNodes?: readonly SpatialBoardNode[];
  readonly allArrows?: readonly SpatialQuickArrow[];
  readonly canUndo: boolean;
  readonly canRedo?: boolean;
  readonly canSyncFromStory: boolean;
  readonly expandBusy: boolean;
  readonly onUndo: () => void;
  readonly onRedo?: () => void;
  readonly onDuplicateNode?: (node: SpatialBoardNode) => void;
  readonly onSyncFromStory?: () => void;
  readonly onUpdateNode: (
    nodeId: string,
    patch: Partial<Pick<SpatialBoardNode, "titleKo" | "bodyKo" | "imageDataUrl" | "assetCategory">>,
  ) => void;
  readonly onDeleteNode: (nodeId: string) => void;
  readonly onExpandBranch: (
    nodeId: string,
    direction: MindmapExpandDirection,
    depth: MindmapExpandDepth,
    useAi: boolean,
  ) => void;
  readonly onRenderLocalImage: (node: SpatialBoardNode) => void;
  readonly onPromoteToAsset?: (node: SpatialBoardNode, category: SpatialBoardNodeAssetCategory) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryMindmapNodeInspector({
  selectedNode,
  allNodes,
  allArrows = [],
  canUndo,
  canRedo = false,
  canSyncFromStory,
  expandBusy,
  onUndo,
  onRedo,
  onDuplicateNode,
  onSyncFromStory,
  onUpdateNode,
  onDeleteNode,
  onExpandBranch,
  onRenderLocalImage,
  onPromoteToAsset,
}: StoryMindmapNodeInspectorProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [assetCategory, setAssetCategory] = useState<SpatialBoardNodeAssetCategory>("character");
  const activeNodes = useMemo(
    () => (allNodes && allNodes.length > 0 ? allNodes : selectedNode ? [selectedNode] : []),
    [allNodes, selectedNode],
  );
  const fairPlay = useMemo(
    () => auditMindmapMysteryFairPlay(activeNodes, allArrows),
    [activeNodes, allArrows],
  );

  const handleAttachImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !selectedNode) return;
    setUploadError(null);
    try {
      const { dataUrl } = await readStoryImageFileDetails(file, new AbortController().signal);
      onUpdateNode(selectedNode.id, { imageDataUrl: dataUrl });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "이미지를 읽지 못했어요.");
    }
  };

  const handleDownloadNodeImage = () => {
    if (!selectedNode?.imageDataUrl || typeof document === "undefined") return;
    const anchor = document.createElement("a");
    anchor.href = selectedNode.imageDataUrl;
    const safeTitle = (selectedNode.titleKo.trim() || selectedNode.id).replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    anchor.download = `mindmap-${safeTitle}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  return (
    <div
      data-testid="mindmap-node-inspector"
      className="space-y-3 rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-fg">
            마인드맵 가지 확장 · 시각 노드 편집
          </span>
          {activeNodes.length > 0 ? (
            <span
              data-testid="mindmap-fairplay-badge"
              className={`rounded border px-1.5 py-0.5 font-semibold tabular-nums ${
                fairPlay.isFairPlayBalanced
                  ? "border-good/45 bg-good/10 text-good"
                  : "border-warn/45 bg-warn/10 text-warn"
              }`}
            >
              {fairPlay.summaryKo}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onSyncFromStory ? (
            <button
              type="button"
              data-testid="mindmap-sync-from-story-btn"
              disabled={!canSyncFromStory}
              title={!canSyncFromStory ? "먼저 대본을 나누거나 소재를 등록해 주세요" : undefined}
              onClick={onSyncFromStory}
              className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>대본·컷 구조로 마인드맵 자동 배치</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid="mindmap-undo-btn"
            disabled={!canUndo}
            onClick={onUndo}
            className={`${BTN} border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg`}
          >
            <Undo2 className="size-3.5" aria-hidden="true" />
            <span>되돌리기</span>
          </button>
          {onRedo ? (
            <button
              type="button"
              data-testid="mindmap-redo-btn"
              disabled={!canRedo}
              onClick={onRedo}
              className={`${BTN} border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg`}
            >
              <Redo2 className="size-3.5" aria-hidden="true" />
              <span>다시 실행</span>
            </button>
          ) : null}
        </div>
      </div>

      {!selectedNode ? (
        <p className="text-fg-2">
          캔버스에서 카드를 하나 고르면 제목·내용 편집, 오른쪽·아래쪽 가지 확장, 카드 이미지 생성·첨부, 일관성 소재 등록을 바로 쓸 수 있어요.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 font-semibold text-fg-2">
              <span>선택 카드 제목</span>
              <input
                type="text"
                data-testid="mindmap-edit-node-title"
                value={selectedNode.titleKo}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onChange={(e) => onUpdateNode(selectedNode.id, { titleKo: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-normal text-fg"
              />
            </label>
            <label className="grid gap-1 font-semibold text-fg-2">
              <span>선택 카드 설명 · 대사 메모</span>
              <input
                type="text"
                data-testid="mindmap-edit-node-body"
                value={selectedNode.bodyKo}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onChange={(e) => onUpdateNode(selectedNode.id, { bodyKo: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-normal text-fg"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
            <button
              type="button"
              data-testid="mindmap-expand-right-fast-btn"
              disabled={expandBusy}
              onClick={() => onExpandBranch(selectedNode.id, "right", "fast", false)}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <ArrowRight className="size-3.5 text-accent" aria-hidden="true" />
              <span>오른쪽 빠른 가지 (+2)</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-expand-bottom-fast-btn"
              disabled={expandBusy}
              onClick={() => onExpandBranch(selectedNode.id, "bottom", "fast", false)}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <ArrowDownRight className="size-3.5 text-accent" aria-hidden="true" />
              <span>아래쪽 빠른 가지 (+2)</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-expand-deep-5angles-btn"
              disabled={expandBusy}
              onClick={() => onExpandBranch(selectedNode.id, "right", "deep", false)}
              className={`${BTN} border-accent bg-accent text-on-accent`}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>심층 5각도 분기 확장</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-expand-ai-btn"
              disabled={expandBusy}
              onClick={() => onExpandBranch(selectedNode.id, "right", "deep", true)}
              className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
            >
              <Wand2 className="size-3.5" aria-hidden="true" />
              <span>{expandBusy ? "AI 가지 생성 중…" : "AI 브레인스토밍 확장"}</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-synthesize-conflict-card-btn"
              disabled={expandBusy}
              onClick={() => {
                const synthesized = synthesizeDramaticConflictCardBody(selectedNode);
                onUpdateNode(selectedNode.id, { bodyKo: synthesized.enrichedBodyKo });
              }}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Wand2 className="size-3.5 text-accent" aria-hidden="true" />
              <span>3축 갈등·반전 설정 보강</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-export-opml20-btn"
              onClick={() => {
                const safeTitle = (selectedNode.titleKo.trim() || selectedNode.id).replace(
                  /[^가-힣A-Za-z0-9_-]+/gu,
                  "-",
                );
                const compiled = compileMindmapOpml20Xml({
                  documentTitle: selectedNode.titleKo || "스토리 마인드맵",
                  nodes: allNodes && allNodes.length > 0 ? allNodes : [selectedNode],
                  arrows: allArrows,
                  rootNodeId: selectedNode.id,
                });
                triggerStoryTextDownload(
                  `mindmap-${safeTitle}-outline.opml`,
                  compiled.opmlXml,
                  "text/x-opml;charset=utf-8",
                );
              }}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Download className="size-3.5 text-accent" aria-hidden="true" />
              <span>계층 아웃라인(.opml)</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-synthesize-fairplay-btn"
              disabled={expandBusy}
              onClick={() => {
                onUpdateNode(selectedNode.id, {
                  bodyKo: synthesizeFairPlayClueAndFoilBody(selectedNode),
                });
              }}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Wand2 className="size-3.5 text-accent" aria-hidden="true" />
              <span>공정 단서·연막 태그 보강</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-export-fairplay-md-btn"
              onClick={() => {
                const safeTitle = (selectedNode.titleKo.trim() || selectedNode.id).replace(
                  /[^가-힣A-Za-z0-9_-]+/gu,
                  "-",
                );
                triggerStoryTextDownload(
                  `mindmap-${safeTitle}-fairplay.fairplay.md`,
                  exportMindmapMysteryFairPlayMarkdown(
                    selectedNode.titleKo || "스토리 마인드맵",
                    activeNodes,
                    allArrows,
                  ),
                  "text/markdown;charset=utf-8",
                );
              }}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Download className="size-3.5 text-accent" aria-hidden="true" />
              <span>공정 추리 검증서(.md)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label="마인드맵 카드 이미지 파일"
              data-testid="mindmap-node-image-input"
              className="sr-only"
              onChange={(e) => {
                void handleAttachImage(e);
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <ImagePlus className="size-3.5 text-accent" aria-hidden="true" />
              <span>카드 이미지 첨부</span>
            </button>
            <button
              type="button"
              data-testid="mindmap-render-node-image-btn"
              onClick={() => onRenderLocalImage(selectedNode)}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Wand2 className="size-3.5 text-accent" aria-hidden="true" />
              <span>로컬 비주얼 생성</span>
            </button>
            {selectedNode.imageDataUrl ? (
              <>
                <button
                  type="button"
                  data-testid="mindmap-export-node-image-btn"
                  onClick={handleDownloadNodeImage}
                  className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>PNG 내려받기</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateNode(selectedNode.id, { imageDataUrl: undefined })}
                  className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
                >
                  <span>이미지 비우기</span>
                </button>
              </>
            ) : null}

            {onPromoteToAsset ? (
              <div className="inline-flex flex-wrap items-center gap-1">
                <select
                  aria-label="등록할 일관성 소재 분류"
                  value={assetCategory}
                  onChange={(e) => setAssetCategory(e.target.value as SpatialBoardNodeAssetCategory)}
                  className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                >
                  <option value="character">인물 소재</option>
                  <option value="location">배경 소재</option>
                  <option value="prop">소품 소재</option>
                </select>
                <button
                  type="button"
                  data-testid="mindmap-promote-asset-btn"
                  onClick={() => onPromoteToAsset(selectedNode, assetCategory)}
                  className={`${BTN} border-accent/45 bg-accent-soft text-accent`}
                >
                  <BookmarkPlus className="size-3.5" aria-hidden="true" />
                  <span>일관성 소재로 등록</span>
                </button>
              </div>
            ) : null}

            {onDuplicateNode && selectedNode.kind !== "sub-board" ? (
              <button
                type="button"
                data-testid="mindmap-duplicate-node-btn"
                onClick={() => onDuplicateNode(selectedNode)}
                className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
              >
                <Copy className="size-3.5 text-accent" aria-hidden="true" />
                <span>복제</span>
              </button>
            ) : null}

            <button
              type="button"
              data-testid="mindmap-delete-node-btn"
              onClick={() => onDeleteNode(selectedNode.id)}
              className={`${BTN} ml-auto border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg`}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>카드 삭제</span>
            </button>
          </div>

          {uploadError ? (
            <p role="alert" className="text-xs text-bad">
              {uploadError}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
