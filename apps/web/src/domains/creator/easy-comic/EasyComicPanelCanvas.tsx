/**
 * 쉬운 웹툰 제작실 인터랙티브 컷 캔버스 — 격자·세로 스크롤 미리보기,
 * 컷 클릭 선택, 말풍선 드래그·미세 이동 및 화자 입 자석 꼬리 안내선을 제공한다.
 */

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from "lucide-react";
import { memo, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  getEasyComicFormat,
  type EasyComicCharacter,
  type EasyComicFormatId,
  type EasyComicPanel,
} from "./easy-comic-catalog";
import {
  computeSmartBubbleLayout,
  renderComicPanelSvg,
} from "./easy-comic-director";
import { computeCrop9x16Bounds, type EasyComicQaPin } from "./easy-comic-readability-qa";
import { getEasyComicVfxPreset } from "./easy-comic-vfx";

export interface EasyComicPanelCanvasProps {
  readonly assetDataUrls?: Readonly<Record<string, string>>;
  readonly panels: readonly EasyComicPanel[];
  readonly characters: readonly EasyComicCharacter[];
  readonly formatId: EasyComicFormatId;
  readonly previewMode: "grid" | "vertical";
  readonly selectedIndex: number;
  /** 고치는 중이 아니면 그림만 보인다. */
  readonly editing: boolean;
  readonly onSelectPanel: (index: number) => void;
  readonly onNudgeBubble: (panelIndex: number, nextOffsetX: number, nextOffsetY: number) => void;
  readonly qaPins?: readonly EasyComicQaPin[];
  readonly activeQaPinId?: string | null;
  readonly showCrop9x16Guide?: boolean;
  readonly onSelectQaPin?: (pinId: string) => void;
}

interface DragState {
  readonly panelIndex: number;
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startClientY: number;
  readonly originOffsetX: number;
  readonly originOffsetY: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

const NUDGE_STEP = 14;

interface EasyComicPanelTileProps {
  readonly assetDataUrls?: Readonly<Record<string, string>>;
  readonly panel: EasyComicPanel;
  readonly index: number;
  readonly characters: readonly EasyComicCharacter[];
  readonly formatId: EasyComicFormatId;
  readonly panelWidth: number;
  readonly panelHeight: number;
  readonly isSelected: boolean;
  readonly editing: boolean;
  readonly isDragging: boolean;
  readonly onSelectPanel: (index: number) => void;
  readonly onBubblePointerDown: (
    event: ReactPointerEvent<SVGRectElement>,
    panelIndex: number,
    panel: EasyComicPanel,
  ) => void;
  readonly onBubblePointerMove: (event: ReactPointerEvent<SVGRectElement>) => void;
  readonly onBubblePointerUp: (event: ReactPointerEvent<SVGRectElement>) => void;
  readonly qaPins?: readonly EasyComicQaPin[];
  readonly activeQaPinId?: string | null;
  readonly showCrop9x16Guide?: boolean;
  readonly onSelectQaPin?: (pinId: string) => void;
}

/** 패널별 SVG 인코딩·말풍선 배치를 메모이즈해 말풍선 드래그 시 비선택 컷의 불필요한 SVG 재렌더를 방지한다. */
const EasyComicPanelTile = memo(function EasyComicPanelTile({
  assetDataUrls,
  panel,
  index,
  characters,
  formatId,
  panelWidth,
  panelHeight,
  isSelected,
  editing,
  isDragging,
  onSelectPanel,
  onBubblePointerDown,
  onBubblePointerMove,
  onBubblePointerUp,
  qaPins,
  activeQaPinId,
  showCrop9x16Guide,
  onSelectQaPin,
}: EasyComicPanelTileProps) {
  const bt = useBilingual("EasyComicPanelTile");
  const crop = computeCrop9x16Bounds(panelWidth, panelHeight);
  const vfxId = panel.vfxId ?? "none";
  const vfxIntensity = panel.vfxIntensity ?? 65;
  const vfxPreset = getEasyComicVfxPreset(vfxId);
  const svgDataUrl = useMemo(() => {
    const svgMarkup = renderComicPanelSvg(panel, characters, formatId, index + 1, { assetDataUrls });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  }, [panel, characters, formatId, index, assetDataUrls]);
  const bubbleLayout = useMemo(
    () => computeSmartBubbleLayout(panel.bubble, panel.shotAngle, panelWidth, panelHeight),
    [panel.bubble, panel.shotAngle, panelWidth, panelHeight],
  );

  return (
    <article
      data-testid={`easy-comic-panel-${index + 1}`}
      data-selected={isSelected ? "true" : "false"}
      data-vfx-id={vfxId}
      data-vfx-intensity={String(vfxIntensity)}
      data-ink="panel"
      className={`atelier-surface-card ink-frame group relative overflow-hidden rounded-xl border bg-card p-2 transition-[border-color,box-shadow] duration-150 motion-reduce:transition-none ${
        isSelected ? "!border-accent ring-2 ring-accent/40" : "border-line hover:border-line-strong"
      }`}
    >
      <div className={editing ? "mb-2 flex items-center justify-between gap-2 px-1" : "hidden"}>
        <button
          type="button"
          onClick={() => onSelectPanel(index)}
          aria-pressed={isSelected}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-left text-xs font-semibold text-fg transition-colors duration-150 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <span className="inline-flex min-w-7 items-center justify-center rounded-md bg-raised px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-fg">
            {String(index + 1).padStart(2, "0")}
          </span>
          <span className="truncate [word-break:keep-all]">{panel.caption || `장면 ${index + 1}`}</span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          {vfxId !== "none" ? (
            <span
              data-testid={`easy-comic-panel-vfx-badge-${index + 1}`}
              className="rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-medium tabular-nums text-accent [word-break:keep-all]"
            >
              {`${vfxPreset.labelKo} ${vfxIntensity}%`}
            </span>
          ) : null}
          <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-medium tabular-nums text-fg-2">
            {panel.sfxText ? panel.sfxText : panel.bgmMood.split(" ")[0]}
          </span>
        </div>
      </div>

      {bubbleLayout.fullLineCount > bubbleLayout.lines.length ? (
        <p role="status" data-testid={`easy-comic-dialogue-overflow-${index + 1}`} className="mb-2 rounded-lg border border-line bg-panel p-2 text-xs font-medium text-fg">
          {bt("대사가 말풍선에 다 들어가지 않아요. 줄바꿈을 줄이거나 컷을 나눠 주세요.", "The dialogue does not fit this bubble. Reduce line breaks or split the panel.")}
        </p>
      ) : null}
      <div className="relative overflow-hidden rounded-lg bg-canvas outline-1 -outline-offset-1 outline-line/50">
        <button
          type="button"
          onClick={() => onSelectPanel(index)}
          aria-label={`${index + 1}번 컷 선택`}
          className="block w-full cursor-pointer p-0 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <img
            src={svgDataUrl}
            alt={`${index + 1}번 컷 — ${panel.bubble.text}`}
            width={panelWidth}
            height={panelHeight}
            draggable={false}
            style={panel.cssFilter && panel.cssFilter !== "none" ? { filter: panel.cssFilter } : undefined}
            className="block h-auto w-full select-none"
          />
        </button>

        {isSelected ? (
          <>
            <svg
              viewBox={`0 0 ${panelWidth} ${panelHeight}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              {showCrop9x16Guide ? (
                <g data-testid="easy-comic-crop-9x16-overlay">
                  {crop.x > 0 ? <>
                    <rect x={0} y={0} width={crop.x} height={panelHeight} fill="var(--color-fg)" fillOpacity="0.22" />
                    <rect x={crop.x + crop.width} y={0} width={crop.x} height={panelHeight} fill="var(--color-fg)" fillOpacity="0.22" />
                  </> : null}
                  {crop.y > 0 ? <>
                    <rect x={0} y={0} width={panelWidth} height={crop.y} fill="var(--color-fg)" fillOpacity="0.22" />
                    <rect x={0} y={crop.y + crop.height} width={panelWidth} height={crop.y} fill="var(--color-fg)" fillOpacity="0.22" />
                  </> : null}
                  <rect x={crop.x} y={crop.y} width={crop.width} height={crop.height} fill="none" stroke="var(--color-accent)" strokeWidth="1.8" strokeDasharray="6 4" />
                </g>
              ) : null}
              {bubbleLayout.hasTail ? (
                <g data-testid="easy-comic-magnetic-tail-guide">
                  <line
                    x1={Math.round(bubbleLayout.centerX)}
                    y1={bubbleLayout.y + bubbleLayout.height}
                    x2={bubbleLayout.mouthAnchor.x}
                    y2={bubbleLayout.mouthAnchor.y}
                    stroke="var(--color-accent)"
                    strokeWidth="1.8"
                    strokeDasharray="4 4"
                    opacity="0.72"
                  />
                  <circle
                    cx={bubbleLayout.mouthAnchor.x}
                    cy={bubbleLayout.mouthAnchor.y}
                    r="6"
                    fill="none"
                    stroke="var(--color-accent)"
                    strokeWidth="2"
                  />
                </g>
              ) : null}

              <rect
                x={bubbleLayout.x}
                y={bubbleLayout.y}
                width={bubbleLayout.width}
                height={bubbleLayout.height}
                rx="18"
                fill="transparent"
                stroke="var(--color-accent)"
                strokeWidth={isDragging ? "2.4" : "1.4"}
                strokeDasharray="5 3"
                className="pointer-events-auto cursor-grab active:cursor-grabbing"
                onPointerDown={(event) => onBubblePointerDown(event, index, panel)}
                onPointerMove={onBubblePointerMove}
                onPointerUp={onBubblePointerUp}
                onPointerCancel={onBubblePointerUp}
              />
            </svg>
            {qaPins && qaPins.length > 0 ? (
              <div data-testid="easy-comic-canvas-qa-pins" className="pointer-events-none absolute inset-0">
                {qaPins.map((pin, pinIdx) => {
                  const active = pin.id === activeQaPinId;
                  const tone = active
                    ? "border-fg bg-accent text-on-accent ring-2 ring-accent/50"
                    : pin.severity === "error"
                      ? "border-bad bg-bad text-on-accent"
                      : pin.severity === "warn"
                        ? "border-warn bg-canvas text-fg"
                        : "border-line-strong bg-card text-fg";
                  return (
                    <button
                      key={pin.id}
                      type="button"
                      data-testid={`easy-comic-canvas-pin-${pin.id}`}
                      aria-label={`가독성 핀 ${pinIdx + 1}: ${pin.titleKo}`}
                      aria-pressed={active}
                      onClick={(event) => { event.stopPropagation(); onSelectQaPin?.(pin.id); }}
                      style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
                      className="pointer-events-auto absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <span className={`inline-flex size-6 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums shadow-sm ${tone}`}>
                        {pinIdx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </article>
  );
});

export function EasyComicPanelCanvas({
  assetDataUrls,
  panels,
  characters,
  formatId,
  previewMode,
  selectedIndex,
  editing,
  onSelectPanel,
  onNudgeBubble,
  qaPins,
  activeQaPinId,
  showCrop9x16Guide,
  onSelectQaPin,
}: EasyComicPanelCanvasProps) {
  const format = getEasyComicFormat(formatId);
  const dragRef = useRef<DragState | null>(null);
  const [draggingPanelIndex, setDraggingPanelIndex] = useState<number | null>(null);

  const selectedPanel = panels[selectedIndex] ?? panels[0];

  const handleBubblePointerDown = (
    event: ReactPointerEvent<SVGRectElement>,
    panelIndex: number,
    panel: EasyComicPanel,
  ) => {
    event.stopPropagation();
    onSelectPanel(panelIndex);
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    dragRef.current = {
      panelIndex,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originOffsetX: panel.bubble.offsetX,
      originOffsetY: panel.bubble.offsetY,
      scaleX: format.panelWidth / rect.width,
      scaleY: format.panelHeight / rect.height,
    };
    setDraggingPanelIndex(panelIndex);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handleBubblePointerMove = (event: ReactPointerEvent<SVGRectElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const dx = Math.round((event.clientX - drag.startClientX) * drag.scaleX);
    const dy = Math.round((event.clientY - drag.startClientY) * drag.scaleY);
    onNudgeBubble(
      drag.panelIndex,
      Math.max(-110, Math.min(110, drag.originOffsetX + dx)),
      Math.max(-24, Math.min(140, drag.originOffsetY + dy)),
    );
  };

  const handleBubblePointerUp = (event: ReactPointerEvent<SVGRectElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    dragRef.current = null;
    setDraggingPanelIndex(null);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const gridClass = previewMode === "vertical"
    ? "mx-auto flex max-w-[440px] flex-col gap-4"
    : "grid grid-cols-2 gap-2 sm:gap-4";

  return (
    <section
      aria-label="웹툰 컷 미리보기 캔버스"
      data-testid="easy-comic-canvas"
      data-preview-mode={previewMode}
      className="min-w-0"
    >
      <div className={gridClass}>
        {panels.map((panel, index) => (
          <EasyComicPanelTile
            key={panel.id}
            assetDataUrls={assetDataUrls}
            panel={panel}
            index={index}
            characters={characters}
            formatId={formatId}
            panelWidth={format.panelWidth}
            panelHeight={format.panelHeight}
            isSelected={editing && index === selectedIndex}
            editing={editing}
            isDragging={draggingPanelIndex === index}
            onSelectPanel={onSelectPanel}
            onBubblePointerDown={handleBubblePointerDown}
            onBubblePointerMove={handleBubblePointerMove}
            onBubblePointerUp={handleBubblePointerUp}
            qaPins={index === selectedIndex ? qaPins : undefined}
            activeQaPinId={index === selectedIndex ? activeQaPinId : null}
            showCrop9x16Guide={index === selectedIndex ? showCrop9x16Guide : false}
            onSelectQaPin={onSelectQaPin}
          />
        ))}
      </div>

      {editing && selectedPanel ? (
        <div
          className="atelier-surface-card mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2"
          aria-label="선택한 컷 말풍선 위치 빠른 조절"
        >
          <p className="m-0 text-sm font-semibold text-fg">말풍선 옮기기</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-label="말풍선 왼쪽으로 이동"
              onClick={() => onNudgeBubble(selectedIndex, Math.max(-110, selectedPanel.bubble.offsetX - NUDGE_STEP), selectedPanel.bubble.offsetY)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="말풍선 위로 이동"
              onClick={() => onNudgeBubble(selectedIndex, selectedPanel.bubble.offsetX, Math.max(-24, selectedPanel.bubble.offsetY - NUDGE_STEP))}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <ArrowUp size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="말풍선 아래로 이동"
              onClick={() => onNudgeBubble(selectedIndex, selectedPanel.bubble.offsetX, Math.min(140, selectedPanel.bubble.offsetY + NUDGE_STEP))}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <ArrowDown size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="말풍선 오른쪽으로 이동"
              onClick={() => onNudgeBubble(selectedIndex, Math.min(110, selectedPanel.bubble.offsetX + NUDGE_STEP), selectedPanel.bubble.offsetY)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNudgeBubble(selectedIndex, 0, 0)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <RotateCcw size={14} aria-hidden="true" />
              위치 초기화
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
