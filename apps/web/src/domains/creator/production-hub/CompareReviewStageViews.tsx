import { SlidersHorizontal } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import {
  COMPARE_OFFSET_LIMIT,
  comparePaneTransformCss,
  compareSourceKey,
  computeCompareContainRect,
  nudgeCompareOffset,
  resolvePaneTransform,
  setCompareOffset,
  type ComparePin,
  type ComparePoolItem,
  type CompareReviewMode,
  type CompareSession,
} from "./compare-review-model";
import { ProcessComparePaneEmptyArt } from "./process-compare-empty-art";
import { processComparePlaceholderArt, processCompareSliderClip } from "./process-compare-model";
import { useCompareElementSize as useElementSize } from "./use-compare-element-size";
import type { useCompareReviewViewport } from "./use-compare-review-viewport";
import type { useProcessCompareSliderDrag } from "./use-process-compare-slider-drag";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { hubText } from "./production-hub-text";

const SOURCE_BADGE: Readonly<Record<ComparePoolItem["source"]["kind"], { readonly ko: string; readonly en: string }>> = {
  revision: { ko: "버전", en: "Version" },
  external: { ko: "외부", en: "External" },
  page: { ko: "회차", en: "Episode" },
  reference: { ko: "레퍼런스", en: "Reference" },
};

export interface CompareDraftPin {
  readonly poolItemId: string;
  readonly pairedPoolItemId?: string;
  readonly x: number;
  readonly y: number;
}

type Bt = (ko: string, en: string) => string;

/** 스테이지 좌표 입력. 마우스 클릭과 키보드 Enter(화면 가운데)가 같은 경로를 쓴다. */
export interface CompareStagePointEvent {
  readonly currentTarget: HTMLElement;
  readonly clientX: number;
  readonly clientY: number;
  stopPropagation(): void;
}

function centerPointEvent(target: HTMLElement): CompareStagePointEvent {
  const rect = target.getBoundingClientRect();
  return {
    currentTarget: target,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
    stopPropagation() {},
  };
}

interface StageImageProps {
  readonly item: ComparePoolItem;
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly naturalSizes: Readonly<Record<string, { w: number; h: number }>>;
  readonly noteNaturalSize: (src: string, img: HTMLImageElement) => void;
  readonly registerImg: (el: HTMLImageElement | null) => void;
  readonly pins: readonly ComparePin[];
  readonly draftPin: CompareDraftPin | null;
  readonly selectedPinId: string | null;
  readonly onPinSelect: (pinId: string | null) => void;
  readonly onContentClick: (event: CompareStagePointEvent) => void;
  /** 상대 이미지와의 차이 영역(이미지 콘텐츠 기준 %). 기준 이미지(A)에만 그린다. */
  readonly diffRegions?: readonly { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[];
}

function StageImage({
  item,
  stageWidth,
  stageHeight,
  naturalSizes,
  noteNaturalSize,
  registerImg,
  pins,
  draftPin,
  selectedPinId,
  onPinSelect,
  onContentClick,
  diffRegions = [],
}: StageImageProps) {
  const src = item.imageUrl ?? processComparePlaceholderArt("image", item.label, 0);
  const natural = naturalSizes[src];
  const rect = computeCompareContainRect(stageWidth, stageHeight, natural?.w ?? 0, natural?.h ?? 0);
  return (
    <div
      role="presentation"
      className="absolute"
      style={{ left: `${rect.leftPct}%`, top: `${rect.topPct}%`, width: `${rect.widthPct}%`, height: `${rect.heightPct}%` }}
      onClick={onContentClick}
    >
      <img
        ref={registerImg}
        src={src}
        alt={item.label}
        draggable={false}
        crossOrigin="anonymous"
        onLoad={(event) => noteNaturalSize(src, event.currentTarget)}
        className="block h-full w-full select-none object-fill"
      />
      <div className="absolute inset-0" aria-hidden={false}>
        {diffRegions.map((region, i) => (
          <div
            key={`diff-${i}`}
            className="crv-diff-region"
            data-testid="crv-diff-region"
            style={{ left: `${region.x}%`, top: `${region.y}%`, width: `${region.width}%`, height: `${region.height}%` }}
          />
        ))}
        {pins.map((pin) => (
          <button
            key={pin.id}
            type="button"
            aria-label={formatI18nTemplate(hubText("핀 {v0}: {v1}"), { v0: pin.number, v1: pin.body })}
            aria-pressed={selectedPinId === pin.id}
            onClick={(event) => { event.stopPropagation(); onPinSelect(selectedPinId === pin.id ? null : pin.id); }}
            className={cn(
              "crv-pin",
              pin.status === "urgent" ? "crv-pin--urgent" : pin.status === "resolved" ? "crv-pin--resolved" : "crv-pin--open",
              selectedPinId === pin.id && "crv-pin--selected",
            )}
            style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
          >
            {pin.number}
          </button>
        ))}
        {draftPin ? (
          <span className="crv-pin crv-pin--draft" style={{ left: `${draftPin.x * 100}%`, top: `${draftPin.y * 100}%` }} aria-hidden="true">
            +
          </span>
        ) : null}
      </div>
    </div>
  );
}

export interface ComparePaneStageProps {
  readonly item: ComparePoolItem | null;
  readonly badge: string;
  readonly pool: readonly ComparePoolItem[];
  readonly onSelectSource: (source: ComparePoolItem["source"]) => void;
  readonly transform: ReturnType<typeof resolvePaneTransform>;
  readonly pins: readonly ComparePin[];
  readonly draftPin: CompareDraftPin | null;
  readonly selectedPinId: string | null;
  readonly onPinSelect: (pinId: string | null) => void;
  readonly interactive: boolean;
  readonly diffRegions?: readonly { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[];
  readonly panHandlers: ReturnType<ReturnType<typeof useCompareReviewViewport>["panHandlers"]> | null;
  readonly onWheelZoom: (factor: number, center: { x: number; y: number }) => void;
  readonly onImageClick: (item: ComparePoolItem, imgEl: HTMLImageElement | null) => (event: CompareStagePointEvent) => void;
  readonly onFocusPane: () => void;
  readonly noteNaturalSize: (src: string, img: HTMLImageElement) => void;
  readonly naturalSizes: Readonly<Record<string, { w: number; h: number }>>;
  readonly registerImg: (el: HTMLImageElement | null) => void;
  readonly registerStage: (el: HTMLDivElement | null) => void;
  readonly bt: Bt;
}

export function ComparePaneStage({
  item,
  badge,
  pool,
  onSelectSource,
  transform,
  pins,
  draftPin,
  selectedPinId,
  onPinSelect,
  interactive,
  diffRegions = [],
  panHandlers,
  onWheelZoom,
  onImageClick,
  onFocusPane,
  noteNaturalSize,
  naturalSizes,
  registerImg,
  registerStage,
  bt,
}: ComparePaneStageProps) {
  const [attachSizeEl, size] = useElementSize<HTMLDivElement>();
  const imgElRef = useRef<HTMLImageElement | null>(null);
  const badgeCopy = item ? SOURCE_BADGE[item.source.kind] : null;

  return (
    <section
      className="min-w-0 rounded-2xl border border-line bg-card"
      aria-label={formatI18nTemplate(bt("비교 페인 {v0}", "Compare pane {v0}"), { v0: String(badge) })}
      onPointerDown={onFocusPane}
      onFocus={onFocusPane}
    >
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-on-accent" aria-hidden="true">
          {badge}
        </span>
        <label className="sr-only" htmlFor={`crv-pane-select-${badge}`}>{bt("이 페인에 표시할 소스", "Source for this pane")}</label>
        <select
          id={`crv-pane-select-${badge}`}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2 text-xs font-bold text-fg"
          value={item?.id ?? ""}
          onChange={(event) => {
            const next = pool.find((candidate) => candidate.id === event.target.value);
            if (next) onSelectSource(next.source);
          }}
        >
          {!item ? <option value="">{bt("선택…", "Select…")}</option> : null}
          {pool.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>{candidate.label}</option>
          ))}
        </select>
        {badgeCopy ? (
          <span className="shrink-0 rounded bg-panel px-1.5 py-0.5 text-xs font-bold text-fg-3">{bt(badgeCopy.ko, badgeCopy.en)}</span>
        ) : null}
      </div>

      <div
        ref={(el) => { attachSizeEl(el); registerStage(el); }}
        className={cn("crv-stage relative w-full overflow-hidden bg-canvas", interactive ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing")}
        style={{ height: "min(58dvh, 540px)" }}
        onWheel={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          onWheelZoom(event.deltaY < 0 ? 1.1 : 1 / 1.1, {
            x: (event.clientX - rect.left) / rect.width,
            y: (event.clientY - rect.top) / rect.height,
          });
        }}
        {...(panHandlers ?? {})}
        data-testid={`crv-stage-${badge}`}
        role={interactive ? "application" : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? bt("비교 이미지. Enter를 누르면 화면 가운데에 핀을 꽂거나 색을 찍어요.", "Compare image. Press Enter to drop a pin or sample color at the center.") : undefined}
        onKeyDown={(event) => {
          if (!interactive || !item || event.key !== "Enter" || event.target !== event.currentTarget) return;
          event.preventDefault();
          onImageClick(item, imgElRef.current)(centerPointEvent(event.currentTarget));
        }}
      >
        <div className="absolute inset-0" style={{ transform: comparePaneTransformCss(transform) }}>
          {item ? (
            <StageImage
              item={item}
              stageWidth={size.width}
              stageHeight={size.height}
              naturalSizes={naturalSizes}
              noteNaturalSize={noteNaturalSize}
              registerImg={(el) => { imgElRef.current = el; registerImg(el); }}
              pins={pins}
              draftPin={draftPin}
              selectedPinId={selectedPinId}
              onPinSelect={onPinSelect}
              onContentClick={onImageClick(item, imgElRef.current)}
              diffRegions={diffRegions}
            />
          ) : (
            <div className="grid h-full place-items-center p-4 text-center">
              <div>
                <ProcessComparePaneEmptyArt />
                <p className="mt-2 text-xs text-fg-2">{bt("위에서 소스를 선택하세요", "Choose a source above")}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-fg-3">
        <span className="min-w-0 truncate font-bold text-fg-2">{item ? item.label : bt("미선택", "Unselected")}</span>
        {item ? <time dateTime={item.addedAt}>{item.addedAt.slice(0, 10)}</time> : null}
      </div>
    </section>
  );
}

export interface LayeredCompareStageProps {
  readonly mode: CompareReviewMode;
  readonly itemA: ComparePoolItem | null;
  readonly itemB: ComparePoolItem | null;
  readonly transform: ReturnType<typeof resolvePaneTransform>;
  readonly opacity: number;
  readonly slider: ReturnType<typeof useProcessCompareSliderDrag>;
  readonly blinkPhase: boolean;
  readonly holdOriginal: boolean;
  readonly diffRegions: readonly { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[];
  readonly pinsA: readonly ComparePin[];
  readonly pinsB: readonly ComparePin[];
  readonly draftPin: CompareDraftPin | null;
  readonly selectedPinId: string | null;
  readonly onPinSelect: (pinId: string | null) => void;
  readonly interactive: boolean;
  readonly panHandlers: ReturnType<ReturnType<typeof useCompareReviewViewport>["panHandlers"]> | null;
  readonly onWheelZoom: (factor: number, center: { x: number; y: number }) => void;
  readonly onImageClick: (item: ComparePoolItem, imgEl: HTMLImageElement | null) => (event: CompareStagePointEvent) => void;
  readonly noteNaturalSize: (src: string, img: HTMLImageElement) => void;
  readonly naturalSizes: Readonly<Record<string, { w: number; h: number }>>;
  readonly registerImg: (index: number, el: HTMLImageElement | null) => void;
  readonly bt: Bt;
}

/** 슬라이더·깜빡·오버레이 공용 레이어 스테이지. 두 이미지가 한 무대에서 겹친다. */
export function LayeredCompareStage({
  mode,
  itemA,
  itemB,
  transform,
  opacity,
  slider,
  blinkPhase,
  holdOriginal,
  diffRegions,
  pinsA,
  pinsB,
  draftPin,
  selectedPinId,
  onPinSelect,
  interactive,
  panHandlers,
  onWheelZoom,
  onImageClick,
  noteNaturalSize,
  naturalSizes,
  registerImg,
  bt,
}: LayeredCompareStageProps) {
  const [attachSizeEl, size] = useElementSize<HTMLDivElement>();
  const imgAElRef = useRef<HTMLImageElement | null>(null);
  const imgBElRef = useRef<HTMLImageElement | null>(null);
  const transformCss = comparePaneTransformCss(transform);

  const activeItemAt = (event: CompareStagePointEvent): { item: ComparePoolItem; img: HTMLImageElement | null } | null => {
    if (mode === "slider") {
      const rect = event.currentTarget.getBoundingClientRect();
      const fraction = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
      return fraction * 100 <= slider.position
        ? (itemA ? { item: itemA, img: imgAElRef.current } : null)
        : (itemB ? { item: itemB, img: imgBElRef.current } : null);
    }
    if (mode === "blink") {
      return blinkPhase
        ? (itemB ? { item: itemB, img: imgBElRef.current } : null)
        : (itemA ? { item: itemA, img: imgAElRef.current } : null);
    }
    return itemB ? { item: itemB, img: imgBElRef.current } : (itemA ? { item: itemA, img: imgAElRef.current } : null);
  };

  const layer = (
    item: ComparePoolItem | null,
    pins: readonly ComparePin[],
    index: 0 | 1,
    imgElRef: React.RefObject<HTMLImageElement | null>,
    layerStyle?: React.CSSProperties,
    layerRef?: React.RefObject<HTMLDivElement | null>,
    hidden = false,
    showDiff = false,
  ): ReactNode => (
    <div
      className="absolute inset-0"
      ref={layerRef}
      style={{ ...layerStyle, visibility: hidden ? "hidden" : undefined }}
      aria-hidden={hidden}
    >
      <div className="absolute inset-0" style={{ transform: transformCss }}>
        {item ? (
          <StageImage
            item={item}
            stageWidth={size.width}
            stageHeight={size.height}
            naturalSizes={naturalSizes}
            noteNaturalSize={noteNaturalSize}
            registerImg={(el) => { imgElRef.current = el; registerImg(index, el); }}
            pins={pins}
            draftPin={draftPin && draftPin.poolItemId === item.id ? draftPin : null}
            selectedPinId={selectedPinId}
            onPinSelect={onPinSelect}
            onContentClick={(event) => {
              event.stopPropagation();
              onImageClick(item, imgElRef.current)(event);
            }}
            diffRegions={showDiff ? diffRegions : []}
          />
        ) : null}
      </div>
      {item ? (
        <span className="absolute left-2 top-2 rounded border border-line bg-panel/90 px-1.5 py-0.5 text-xs font-semibold text-fg">
          {item.label}
        </span>
      ) : null}
    </div>
  );

  return (
    <div
      role={interactive ? "application" : "presentation"}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? bt("비교 이미지. Enter를 누르면 화면 가운데에 핀을 꽂거나 색을 찍어요.", "Compare image. Press Enter to drop a pin or sample color at the center.") : undefined}
      onKeyDown={(event) => {
        if (!interactive || event.key !== "Enter" || event.target !== event.currentTarget) return;
        event.preventDefault();
        const pointEvent = centerPointEvent(event.currentTarget);
        const active = activeItemAt(pointEvent);
        if (active) onImageClick(active.item, active.img)(pointEvent);
      }}
      ref={(el) => { attachSizeEl(el); if (mode === "slider") slider.attachStage(el); }}
      className={cn("crv-stage relative w-full overflow-hidden rounded-2xl bg-canvas", interactive ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing")}
      style={{ height: "min(58dvh, 540px)" }}
      data-testid={`crv-stage-${mode}`}
      onWheel={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        onWheelZoom(event.deltaY < 0 ? 1.1 : 1 / 1.1, {
          x: (event.clientX - rect.left) / rect.width,
          y: (event.clientY - rect.top) / rect.height,
        });
      }}
      onClick={(event) => {
        if (!interactive) return;
        const active = activeItemAt(event);
        if (active) onImageClick(active.item, active.img)(event);
      }}
      {...(mode === "slider"
        ? {
            onPointerDown: slider.onPointerDown,
            onPointerMove: slider.onPointerMove,
            onPointerUp: slider.onPointerUp,
            onPointerCancel: slider.onPointerUp,
          }
        : (panHandlers ?? {}))}
    >
      {holdOriginal ? (
        <>
          {layer(itemA, pinsA, 0, imgAElRef, undefined, undefined, false, false)}
          <span
            data-testid="crv-holding-original-badge"
            className="pointer-events-none absolute right-3 top-3 rounded-lg border border-accent bg-panel/95 px-2.5 py-1 text-xs font-bold text-accent shadow-sm"
          >
            {bt("원본 대조 중 (A)", "Holding original (A)")}
          </span>
        </>
      ) : mode === "slider" ? (
        <>
          {layer(itemB, pinsB, 1, imgBElRef)}
          {layer(itemA, pinsA, 0, imgAElRef, { clipPath: processCompareSliderClip(slider.position) }, slider.beforeRef, false, true)}
          <div
            className="pcv-slider-handle"
            ref={slider.handleRef}
            data-testid="crv-slider-handle"
            data-dragging={slider.isDragging}
            style={{ left: `${slider.position}%` }}
            role="slider"
            tabIndex={0}
            aria-label={bt("이전·이후 비교 슬라이더", "Before-after compare slider")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(slider.position)}
            aria-valuetext={`${Math.round(slider.position)}%`}
            onKeyDown={slider.onKeyDown}
          >
            <div className="pcv-slider-line" aria-hidden="true" />
            <div className="pcv-slider-knob" aria-hidden="true">
              <SlidersHorizontal size={18} />
            </div>
          </div>
        </>
      ) : mode === "blink" ? (
        <>
          {layer(itemA, pinsA, 0, imgAElRef, { opacity: blinkPhase ? 0 : 1 }, undefined, false, true)}
          {layer(itemB, pinsB, 1, imgBElRef, { opacity: blinkPhase ? 1 : 0 })}
        </>
      ) : (
        <>
          {layer(itemA, pinsA, 0, imgAElRef, undefined, undefined, false, true)}
          {layer(itemB, pinsB, 1, imgBElRef, { opacity })}
        </>
      )}
    </div>
  );
}

export interface OffsetEditorProps {
  readonly session: CompareSession;
  readonly item: ComparePoolItem;
  readonly onSessionChange: (next: CompareSession) => void;
  readonly bt: Bt;
}

export function OffsetEditor({ session, item, onSessionChange, bt }: OffsetEditorProps) {
  const offset = session.offsets[compareSourceKey(item.source)] ?? { dx: 0, dy: 0 };
  const step = 0.005;
  return (
    <div className="mt-1 space-y-1.5">
      {(["dx", "dy"] as const).map((axis) => (
        <label key={axis} className="flex items-center gap-2 text-xs text-fg-2">
          <span className="w-14 shrink-0">{axis === "dx" ? bt("가로 이동", "Horizontal") : bt("세로 이동", "Vertical")}</span>
          <input
            type="range"
            min={-COMPARE_OFFSET_LIMIT}
            max={COMPARE_OFFSET_LIMIT}
            step={step}
            value={offset[axis]}
            aria-label={axis === "dx" ? bt("가로 정렬 오프셋", "Horizontal alignment offset") : bt("세로 정렬 오프셋", "Vertical alignment offset")}
            onChange={(event) => {
              const value = Number(event.target.value);
              onSessionChange(nudgeCompareOffset(session, item.source, {
                dx: axis === "dx" ? value - offset.dx : 0,
                dy: axis === "dy" ? value - offset.dy : 0,
              }));
            }}
            className="flex-1"
          />
          <span className="w-12 shrink-0 text-right">{offset[axis].toFixed(3)}</span>
        </label>
      ))}
      <button
        type="button"
        disabled={offset.dx === 0 && offset.dy === 0}
        onClick={() => onSessionChange(setCompareOffset(session, item.source, { dx: 0, dy: 0 }))}
        className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 text-xs font-bold text-fg-2 disabled:opacity-50"
      >
        {bt("오프셋 초기화", "Reset offset")}
      </button>
    </div>
  );
}
