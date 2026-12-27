import type {
  BranchingNarrativeGraph,
  BranchingNarrativeHotspot,
  BranchingNarrativeHotspotAction,
} from "@toonstudio/contracts";
import { Download, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState, type MouseEvent, type ReactElement } from "react";

import { BOOK_TRIM_PRESETS, findBookTrimPreset } from "../export/studio-book-layout-model";
import { PictureBookSpreadGuideOverlay } from "./PictureBookSpreadGuideOverlay";
import {
  PICTURE_BOOK_COMPATIBILITY_MATRIX,
  PICTURE_BOOK_COMPATIBILITY_NOTICE,
  PICTURE_BOOK_FORMAT,
  PICTURE_BOOK_SCHEMA_VERSION,
  buildHotspotAccessibleLabel,
  createDefaultPictureBookGraph,
  extractNodePictureBook,
  serializeTsbookJson,
  setNodeSpreadMode,
  updateNodePictureBookInGraph,
  validatePictureBookDocument,
  type PictureBookDocument,
} from "./picture-book-interactive-contract";

import { cx } from "@/shared/lib/cx";

export interface PictureBookHotspotEditorProps {
  readonly trimPresetId?: string;
  readonly initialGraph?: BranchingNarrativeGraph;
  readonly initialNodeId?: string;
  readonly showGuideDefault?: boolean;
  readonly onChangeGraph?: (next: BranchingNarrativeGraph) => void;
  readonly onClose?: () => void;
}

const BTN_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

const INPUT_BASE =
  "min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

function clampPct(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)) * 10) / 10;
}

function buildHotspotId(existing: readonly BranchingNarrativeHotspot[]): string {
  let index = existing.length + 1;
  const used = new Set(existing.map((item) => item.id));
  while (used.has(`hs-${index}`)) index += 1;
  return `hs-${index}`;
}

export function PictureBookHotspotEditor({
  trimPresetId = "square-210",
  initialGraph,
  initialNodeId,
  showGuideDefault = true,
  onChangeGraph,
  onClose,
}: PictureBookHotspotEditorProps): ReactElement {
  const [graph, setGraph] = useState<BranchingNarrativeGraph>(
    () => initialGraph ?? createDefaultPictureBookGraph(),
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    () => initialNodeId ?? initialGraph?.startNodeId ?? graph.startNodeId,
  );
  const [showGuide, setShowGuide] = useState(showGuideDefault);
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(() => {
    const firstNode = graph.nodes.find((node) => node.id === (initialNodeId ?? graph.startNodeId)) ?? graph.nodes[0];
    return firstNode ? (extractNodePictureBook(firstNode).hotspots[0]?.id ?? null) : null;
  });
  const [statusMessage, setStatusMessage] = useState<{ readonly tone: "info" | "warn"; readonly text: string } | null>(null);

  const preset = findBookTrimPreset(trimPresetId) ?? findBookTrimPreset("square-210") ?? BOOK_TRIM_PRESETS[0];
  const currentNode = graph.nodes.find((node) => node.id === selectedNodeId) ?? graph.nodes[0];
  const nodePictureBook = currentNode ? extractNodePictureBook(currentNode) : null;
  const hotspots = nodePictureBook?.hotspots ?? [];
  const activeHotspot = hotspots.find((hs) => hs.id === selectedHotspotId) ?? hotspots[0] ?? null;

  const nodeTitleById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node.title || node.id])),
    [graph.nodes],
  );

  const docSnapshot: PictureBookDocument = useMemo(
    () => ({
      format: PICTURE_BOOK_FORMAT,
      schemaVersion: PICTURE_BOOK_SCHEMA_VERSION,
      title: graph.title.trim() || "새 인터랙티브 그림책",
      language: "ko",
      trimPresetId: preset.id,
      spreadMode: nodePictureBook?.spreadMode ?? "spread",
      readingDirection: "ltr",
      audioAssets: {},
      graph,
    }),
    [graph, nodePictureBook?.spreadMode, preset.id],
  );

  const validation = useMemo(() => validatePictureBookDocument(docSnapshot), [docSnapshot]);

  const commitGraph = (next: BranchingNarrativeGraph): void => {
    setGraph(next);
    onChangeGraph?.(next);
  };

  const patchHotspot = (hotspotId: string, updater: (hs: BranchingNarrativeHotspot) => BranchingNarrativeHotspot): void => {
    if (!currentNode) return;
    commitGraph(
      updateNodePictureBookInGraph(graph, currentNode.id, (pb) => ({
        ...pb,
        hotspots: pb.hotspots.map((hs) => (hs.id === hotspotId ? updater(hs) : hs)),
      })),
    );
  };

  const addHotspot = (xPct = 20, yPct = 25): void => {
    if (!currentNode) return;
    const id = buildHotspotId(hotspots);
    const wPct = 22;
    const hPct = 22;
    const nextHs: BranchingNarrativeHotspot = {
      id,
      xPct: clampPct(xPct, 0, 100 - wPct),
      yPct: clampPct(yPct, 0, 100 - hPct),
      wPct,
      hPct,
      action: "show-caption",
      captionKo: "새 설명을 입력해 주세요.",
    };
    commitGraph(
      updateNodePictureBookInGraph(graph, currentNode.id, (pb) => ({
        ...pb,
        hotspots: [...pb.hotspots, nextHs],
      })),
    );
    setSelectedHotspotId(id);
    setStatusMessage({ tone: "info", text: "핫스팟을 추가했어요. 자막 대체 텍스트와 동작을 확인해 주세요." });
  };

  const removeHotspot = (hotspotId: string): void => {
    if (!currentNode) return;
    const remaining = hotspots.filter((hs) => hs.id !== hotspotId);
    commitGraph(
      updateNodePictureBookInGraph(graph, currentNode.id, (pb) => ({
        ...pb,
        hotspots: remaining,
      })),
    );
    setSelectedHotspotId(remaining[0]?.id ?? null);
  };

  const handleSpreadClick = (event: MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const clickX = ((event.clientX - rect.left) / rect.width) * 100;
    const clickY = ((event.clientY - rect.top) / rect.height) * 100;
    if (!activeHotspot) {
      addHotspot(clickX - 11, clickY - 11);
      return;
    }
    patchHotspot(activeHotspot.id, (hs) => ({
      ...hs,
      xPct: clampPct(clickX - hs.wPct / 2, 0, 100 - hs.wPct),
      yPct: clampPct(clickY - hs.hPct / 2, 0, 100 - hs.hPct),
    }));
  };

  const handleDownloadTsbook = (): void => {
    try {
      const json = serializeTsbookJson(docSnapshot);
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${(graph.title.trim() || "picture-book").replace(/[^\p{L}\p{N}_-]+/gu, "-")}.tsbook.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setStatusMessage({ tone: "info", text: ".tsbook.json 파일을 저장했어요." });
    } catch (error) {
      setStatusMessage({
        tone: "warn",
        text: error instanceof Error ? error.message : ".tsbook.json 저장을 진행할 수 없어요.",
      });
    }
  };

  const spreadMode = nodePictureBook?.spreadMode ?? "spread";
  const aspectRatio =
    spreadMode === "spread"
      ? `${preset.spec.trimWidthMm * 2 + preset.spec.bleedMm * 2} / ${preset.spec.trimHeightMm + preset.spec.bleedMm * 2}`
      : `${preset.spec.trimWidthMm + preset.spec.bleedMm * 2} / ${preset.spec.trimHeightMm + preset.spec.bleedMm * 2}`;

  return (
    <section
      aria-label="인터랙티브 그림책 핫스팟 편집기"
      data-testid="picture-book-hotspot-editor"
      className="space-y-3 border-t border-line pt-3 text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-fg">인터랙티브 그림책 핫스팟 편집</h3>
          <p className="text-xs text-fg-3">
            펼침면을 클릭해 선택된 핫스팟 위치를 옮기거나 아래 수치로 정밀하게 조정해요.
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="핫스팟 편집기 닫기"
            className={cx(BTN_BASE, "border-line bg-card text-fg-2 hover:bg-raised")}
          >
            <X size={14} aria-hidden /> 닫기
          </button>
        ) : null}
      </div>

      {/* 노드 · 보기 · 가이드 컨트롤 */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-[160px] flex-1 items-center gap-2 text-xs font-medium text-fg-2">
          <span className="shrink-0">페이지</span>
          <select
            aria-label="편집할 페이지"
            value={currentNode?.id ?? ""}
            onChange={(event) => {
              const nextId = event.target.value;
              setSelectedNodeId(nextId);
              const target = graph.nodes.find((node) => node.id === nextId);
              setSelectedHotspotId(target ? (extractNodePictureBook(target).hotspots[0]?.id ?? null) : null);
            }}
            className={INPUT_BASE}
          >
            {graph.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.title || node.id}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-pressed={spreadMode === "spread"}
          onClick={() => {
            if (!currentNode) return;
            commitGraph(setNodeSpreadMode(graph, currentNode.id, spreadMode === "spread" ? "single" : "spread"));
          }}
          className={cx(
            BTN_BASE,
            spreadMode === "spread" ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
          )}
        >
          {spreadMode === "spread" ? "펼침면" : "단면"}
        </button>
        <button
          type="button"
          aria-pressed={showGuide}
          onClick={() => setShowGuide((prev) => !prev)}
          className={cx(
            BTN_BASE,
            showGuide ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
          )}
        >
          접지선 가이드
        </button>
        <button
          type="button"
          onClick={() => addHotspot()}
          className={cx(BTN_BASE, "border-line bg-card text-fg hover:bg-raised")}
        >
          <Plus size={14} aria-hidden /> 핫스팟 추가
        </button>
      </div>

      {/* 펼침면 인터랙티브 미리보기 */}
      <div
        role="group"
        aria-label="펼침면 핫스팟 배치 영역"
        data-testid="picture-book-spread-canvas"
        style={{ aspectRatio }}
        className="relative w-full overflow-hidden rounded-lg border border-line bg-card"
      >
        <button
          type="button"
          aria-label="펼침면 빈 곳을 눌러 핫스팟 위치 지정"
          onClick={handleSpreadClick}
          className="absolute inset-0 h-full w-full cursor-crosshair bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        />
        {showGuide && spreadMode === "spread" ? (
          <PictureBookSpreadGuideOverlay spec={preset.spec} />
        ) : null}
        {hotspots.map((hs) => {
          const isSelected = activeHotspot?.id === hs.id;
          return (
            <button
              key={hs.id}
              type="button"
              data-testid={`hotspot-box-${hs.id}`}
              aria-pressed={isSelected}
              aria-label={`핫스팟 ${hs.id}: ${buildHotspotAccessibleLabel(hs, nodeTitleById)}`}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedHotspotId(hs.id);
              }}
              style={{
                left: `${hs.xPct}%`,
                top: `${hs.yPct}%`,
                width: `${hs.wPct}%`,
                height: `${hs.hPct}%`,
              }}
              className={cx(
                "absolute min-h-11 min-w-11 rounded border-2 px-1 text-[11px] font-bold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                isSelected
                  ? "border-bad bg-card/90 text-bad"
                  : "border-good bg-card/90 text-good hover:bg-raised",
              )}
            >
              <span className="truncate">{hs.id}</span>
            </button>
          );
        })}
      </div>

      {/* 선택 핫스팟 속성 */}
      {activeHotspot ? (
        <div className="space-y-2 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg">선택 핫스팟: {activeHotspot.id}</span>
            <button
              type="button"
              onClick={() => removeHotspot(activeHotspot.id)}
              className={cx(BTN_BASE, "border-line bg-card text-bad hover:bg-raised")}
            >
              <Trash2 size={14} aria-hidden /> 삭제
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["xPct", "X %", 0, 100 - activeHotspot.wPct],
                ["yPct", "Y %", 0, 100 - activeHotspot.hPct],
                ["wPct", "너비 %", 1, 100 - activeHotspot.xPct],
                ["hPct", "높이 %", 1, 100 - activeHotspot.yPct],
              ] as const
            ).map(([field, label, min, max]) => (
              <label key={field} className="space-y-1 text-xs text-fg-2">
                <span>{label}</span>
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={1}
                  value={activeHotspot[field]}
                  onChange={(event) => {
                    const nextVal = clampPct(Number(event.target.value), min, Math.max(min, max));
                    patchHotspot(activeHotspot.id, (hs) => ({ ...hs, [field]: nextVal }));
                  }}
                  className={INPUT_BASE}
                />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-fg-2">
              <span>동작</span>
              <select
                aria-label="핫스팟 동작"
                value={activeHotspot.action}
                onChange={(event) => {
                  const action = event.target.value as BranchingNarrativeHotspotAction;
                  patchHotspot(activeHotspot.id, (hs) => ({
                    ...hs,
                    action,
                    ...(action === "goto-node" && !hs.targetNodeId
                      ? { targetNodeId: graph.nodes.find((n) => n.id !== currentNode?.id)?.id ?? graph.startNodeId }
                      : {}),
                  }));
                }}
                className={INPUT_BASE}
              >
                <option value="show-caption">자막 표시</option>
                <option value="play-sfx">효과음 재생</option>
                <option value="goto-node">다른 페이지로 이동</option>
              </select>
            </label>
            {activeHotspot.action === "play-sfx" ? (
              <label className="space-y-1 text-xs text-fg-2">
                <span>효과음 오디오 ID</span>
                <input
                  type="text"
                  value={activeHotspot.sfxAudioId ?? ""}
                  onChange={(event) =>
                    patchHotspot(activeHotspot.id, (hs) => ({ ...hs, sfxAudioId: event.target.value }))
                  }
                  placeholder="예: door-knock"
                  className={INPUT_BASE}
                />
              </label>
            ) : activeHotspot.action === "goto-node" ? (
              <label className="space-y-1 text-xs text-fg-2">
                <span>이동할 페이지</span>
                <select
                  aria-label="이동할 페이지"
                  value={activeHotspot.targetNodeId ?? ""}
                  onChange={(event) =>
                    patchHotspot(activeHotspot.id, (hs) => ({ ...hs, targetNodeId: event.target.value }))
                  }
                  className={INPUT_BASE}
                >
                  {graph.nodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.title || node.id}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <label className="block space-y-1 text-xs text-fg-2">
            <span>자막·대체 텍스트 (필수)</span>
            <input
              type="text"
              aria-label="자막 대체 텍스트"
              value={activeHotspot.captionKo ?? ""}
              maxLength={240}
              onChange={(event) =>
                patchHotspot(activeHotspot.id, (hs) => ({ ...hs, captionKo: event.target.value }))
              }
              placeholder="소리 없이 보는 독자와 스크린리더를 위한 설명을 적어 주세요"
              className={INPUT_BASE}
            />
          </label>
        </div>
      ) : (
        <p className="text-xs text-fg-3">아직 배치한 핫스팟이 없어요. 위 버튼이나 펼침면을 눌러 추가해 보세요.</p>
      )}

      {/* 검증 결과 & .tsbook 저장 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
        <p role="status" aria-live="polite" className="text-xs text-fg-2">
          {statusMessage?.text ??
            (validation.valid
              ? `검증 통과 · 핫스팟 ${hotspots.length}개`
              : `확인 필요: ${validation.issues[0]}`)}
        </p>
        <button
          type="button"
          data-testid="picture-book-export-tsbook"
          onClick={handleDownloadTsbook}
          className={cx(BTN_BASE, "border-accent bg-accent-soft text-fg hover:bg-raised")}
        >
          <Download size={14} aria-hidden /> .tsbook.json 저장
        </button>
      </div>

      {/* 정직한 호환 매트릭스 */}
      <div className="space-y-1.5 border-t border-line pt-2.5" data-testid="picture-book-compat-matrix">
        <p className="text-xs font-semibold text-fg">{PICTURE_BOOK_COMPATIBILITY_NOTICE}</p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs text-fg-2">
            <thead>
              <tr className="border-b border-line text-fg-3">
                <th className="py-1.5 pr-2 font-semibold">출력</th>
                <th className="py-1.5 pr-2 font-semibold">텍스트 오버레이</th>
                <th className="py-1.5 pr-2 font-semibold">오디오</th>
                <th className="py-1.5 font-semibold">탭 분기·핫스팟</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {PICTURE_BOOK_COMPATIBILITY_MATRIX.map((row) => (
                <tr key={row.target}>
                  <td className="py-1.5 pr-2 font-medium text-fg">{row.target}</td>
                  <td className="py-1.5 pr-2">{row.textOverlay}</td>
                  <td className="py-1.5 pr-2">{row.audio}</td>
                  <td className="py-1.5">{row.hotspotBranching}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export default PictureBookHotspotEditor;
