/**
 * 휴대폰 한 화면 밖의 원고를 반투명하게 가린다. 그림을 확대하거나 회전해도
 * 조작부와 화면 번호는 원래 크기로 남고 가림막 위에서 계속 그릴 수 있다.
 */
import { createPortal } from "react-dom";
import { AlertTriangle, Eye, EyeOff, Scan, Smartphone, X } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import { safeAreaMargin } from "../workspace/webtoon-guides";
import { STUDIO_SCROLL_RHYTHM_OVERSIZED_PANEL_SCREENS } from "../studio-scroll-rhythm";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type WebtoonViewAreaAspectRatio = "9:16" | "9:19.5" | "9:20";

export interface WebtoonViewAreaPanelLike {
  readonly id: string;
  readonly y: number;
  readonly height: number;
}

export interface StudioWebtoonViewAreaOverlayProps {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  /** 캔버스 좌표계 기준 현재 스크롤 Y 위치(px). */
  readonly scrollTop: number;
  /** 캔버스 표시 배율(기본 1). */
  readonly scale?: number;
  readonly visible?: boolean;
  readonly aspectRatio?: WebtoonViewAreaAspectRatio;
  /** 마스크 어둡기 농도(0.2..0.85, 기본 0.56). */
  readonly maskOpacity?: number;
  /** 직접 지정하면 안전선 표시를 고정한다. 생략하면 처음에 보이고 작가가 끌 수 있다. */
  readonly showSafeMargins?: boolean;
  /** 1.4 화면 초과 긴 컷 표시용 선택 컷 목록. */
  readonly panels?: readonly WebtoonViewAreaPanelLike[];
  readonly className?: string;
  /** 실제 편집기에서는 가림막만 원고 좌표계에 놓고, 조작부는 회전·확대하지 않는다. */
  readonly maskHost?: HTMLElement;
  readonly maskTransform?: string;
  readonly onChangeAspectRatio?: (ratio: WebtoonViewAreaAspectRatio) => void;
  readonly onToggleVisible?: (nextVisible: boolean) => void;
  readonly onChangeMaskOpacity?: (nextOpacity: number) => void;
}

interface AspectPreset {
  readonly id: WebtoonViewAreaAspectRatio;
  readonly label: string;
  readonly widthUnit: number;
  readonly heightUnit: number;
  readonly deviceHint: string;
}

const ASPECT_PRESETS: readonly AspectPreset[] = Object.freeze([
  { id: "9:16", label: "9:16", widthUnit: 9, heightUnit: 16, deviceHint: "표준" },
  { id: "9:19.5", label: "9:19.5", widthUnit: 9, heightUnit: 19.5, deviceHint: "와이드" },
  { id: "9:20", label: "9:20", widthUnit: 9, heightUnit: 20, deviceHint: "롱스크린" },
]);

const INTERACTIVE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function presetForRatio(ratio: WebtoonViewAreaAspectRatio): AspectPreset {
  return ASPECT_PRESETS.find((preset) => preset.id === ratio) ?? ASPECT_PRESETS[0]!;
}

export function StudioWebtoonViewAreaOverlay({
  canvasWidth,
  canvasHeight,
  scrollTop,
  scale = 1,
  visible,
  aspectRatio,
  maskOpacity,
  showSafeMargins,
  panels = [],
  className,
  maskHost,
  maskTransform,
  onChangeAspectRatio,
  onToggleVisible,
  onChangeMaskOpacity,
}: StudioWebtoonViewAreaOverlayProps): ReactElement {
  const bt = useBilingual("studio.webtoonViewArea");
  const [internalVisible, setInternalVisible] = useState(true);
  const [internalMargins, setInternalMargins] = useState(true);
  const [internalRatio, setInternalRatio] =
    useState<WebtoonViewAreaAspectRatio>("9:19.5");
  const [internalOpacity, setInternalOpacity] = useState(0.56);

  const isVisible = visible ?? internalVisible;
  const marginsVisible = showSafeMargins ?? internalMargins;
  const currentRatio = aspectRatio ?? internalRatio;
  const currentOpacity = clamp(maskOpacity ?? internalOpacity, 0.2, 0.85);
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const safeCanvasW = Math.max(1, Number.isFinite(canvasWidth) ? canvasWidth : 720);
  const safeCanvasH = Math.max(1, Number.isFinite(canvasHeight) ? canvasHeight : 1_280);
  const preset = presetForRatio(currentRatio);

  const geometry = useMemo(() => {
    const viewHeightCanvasPx = Math.round(
      safeCanvasW * (preset.heightUnit / preset.widthUnit),
    );
    const maxWindowTop = Math.max(0, safeCanvasH - viewHeightCanvasPx);
    const clampedTop = clamp(
      Number.isFinite(scrollTop) ? scrollTop : 0,
      0,
      maxWindowTop,
    );
    const windowHeight = Math.min(safeCanvasH, viewHeightCanvasPx);
    const windowBottom = Math.min(safeCanvasH, clampedTop + windowHeight);
    const bottomVeilHeight = Math.max(0, safeCanvasH - windowBottom);
    // 마지막에 남는 일부도 한 화면이다. 끝에서는 앞 화면과 겹쳐 보여도 마지막 번호를 쓴다.
    const totalScreens = Math.ceil(safeCanvasH / viewHeightCanvasPx);
    const currentScreenIndex = clampedTop === maxWindowTop
      ? totalScreens
      : Math.floor(clampedTop / viewHeightCanvasPx) + 1;

    return {
      viewHeightCanvasPx,
      windowTop: clampedTop,
      windowHeight,
      windowBottom,
      bottomVeilHeight,
      currentScreenIndex,
      totalScreens,
    };
  }, [preset.heightUnit, preset.widthUnit, safeCanvasH, safeCanvasW, scrollTop]);

  const safeMargin = useMemo(() => safeAreaMargin(safeCanvasW), [safeCanvasW]);

  const oversizedPanels = useMemo(
    () =>
      panels.filter(
        (panel) =>
          Number.isFinite(panel.height) &&
          panel.height > 0 &&
          panel.height / geometry.viewHeightCanvasPx >
            STUDIO_SCROLL_RHYTHM_OVERSIZED_PANEL_SCREENS,
      ),
    [geometry.viewHeightCanvasPx, panels],
  );

  const handleSelectRatio = (next: WebtoonViewAreaAspectRatio) => {
    if (onChangeAspectRatio) {
      onChangeAspectRatio(next);
    } else {
      setInternalRatio(next);
    }
  };

  const handleToggle = () => {
    const next = !isVisible;
    if (onToggleVisible) {
      onToggleVisible(next);
    } else {
      setInternalVisible(next);
    }
  };

  const handleOpacityChange = (next: number) => {
    const clamped = clamp(next, 0.2, 0.85);
    if (onChangeMaskOpacity) {
      onChangeMaskOpacity(clamped);
    } else {
      setInternalOpacity(clamped);
    }
  };

  const maskFill = `oklch(0.10 0.01 70 / ${currentOpacity.toFixed(2)})`;
  const position = geometry.totalScreens === 1
    ? bt("한 화면에 다 보여요", "Fits on one screen")
    : formatI18nTemplate(bt("{current} / {total}화면", "Screen {current} of {total}"), {
      current: geometry.currentScreenIndex, total: geometry.totalScreens,
    });
  const closesGuide = Boolean(maskHost && visible && onToggleVisible);

  const mask = isVisible ? (
        <div
          aria-hidden="true"
          data-view-area-mask-layer="true"
          className="pointer-events-none absolute inset-0"
        >
          {/* 위쪽 가림막 */}
          <div
            data-view-area-veil="top"
            className="absolute inset-x-0 top-0"
            style={{
              height: geometry.windowTop * safeScale,
              backgroundColor: maskFill,
            }}
          />

          {/* 현재 스마트폰 시야 창 */}
          <div
            data-view-area-window="true"
            data-window-top={geometry.windowTop}
            data-window-height={geometry.windowHeight}
            className="absolute inset-x-0 border-y-2 border-accent"
            style={{
              top: geometry.windowTop * safeScale,
              height: geometry.windowHeight * safeScale,
            }}
          >
            {marginsVisible ? (
              <>
                <div
                  data-view-area-safe-margin="left"
                  className="absolute inset-y-0 border-r border-dashed border-accent/60"
                  style={{ left: safeMargin.left * safeScale }}
                />
                <div
                  data-view-area-safe-margin="right"
                  className="absolute inset-y-0 border-l border-dashed border-accent/60"
                  style={{ right: safeMargin.right * safeScale }}
                />
              </>
            ) : null}
          </div>

          {/* 아래쪽 가림막 */}
          <div
            data-view-area-veil="bottom"
            className="absolute inset-x-0 bottom-0"
            style={{
              height: geometry.bottomVeilHeight * safeScale,
              backgroundColor: maskFill,
            }}
          />

          {/* 1.4화면 초과 긴 컷 마커 */}
          {oversizedPanels.map((panel) => {
            const screens = panel.height / geometry.viewHeightCanvasPx;
            return (
              <div
                key={panel.id}
                data-oversized-panel-id={panel.id}
                className="absolute inset-x-1 rounded-md border border-dashed border-warn bg-warn/10"
                style={{
                  top: clamp(panel.y, 0, safeCanvasH) * safeScale,
                  height: Math.min(panel.height, safeCanvasH) * safeScale,
                }}
              >
                <span className="absolute right-2 top-1 inline-flex items-center gap-1 rounded-md border border-warn/50 bg-panel/95 px-2 py-0.5 text-xs font-bold tabular-nums text-warn">
                  <AlertTriangle size={12} aria-hidden />
                  {formatI18nTemplate(bt("긴 컷 {count}화면", "Tall panel · {count} screens"), { count: screens.toFixed(1) })}
                </span>
              </div>
            );
          })}
        </div>
      ) : null;

  return (
    <div
      data-webtoon-view-area-overlay="true"
      data-aspect-ratio={currentRatio}
      data-mask-visible={isVisible ? "true" : "false"}
      className={cn(
        "pointer-events-none relative @container min-w-0 select-none [word-break:keep-all]",
        className,
      )}
      style={maskHost ? undefined : {
        width: safeCanvasW * safeScale,
        height: safeCanvasH * safeScale,
      }}
    >
      {/* 상단·하단 반투명 시야 마스크 + 현재 스마트폰 표시 창 프레임 */}
      {maskHost && mask ? createPortal(
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{
            width: safeCanvasW * safeScale, height: safeCanvasH * safeScale, transform: maskTransform,
          }}>{mask}</div>
        </div>,
        maskHost,
      ) : mask}

      {/* 플로팅 컨트롤 바 (pointer-events-auto, 44px 터치 타깃) */}
      <div
        role="toolbar"
        aria-label={bt("휴대폰 한 화면 보기", "Phone preview")}
        className="pointer-events-auto sticky top-2 z-20 mx-auto flex w-full max-w-full flex-wrap items-center gap-1 rounded-xl border border-line bg-panel p-1 text-xs font-bold tabular-nums text-fg shadow-lg @[640px]:w-fit"
      >
        <div
          role="group"
          aria-label={bt("휴대폰 화면비", "Phone aspect ratio")}
          className="flex min-w-0 flex-1 flex-wrap gap-0.5 @[640px]:flex-none"
        >
          {ASPECT_PRESETS.map((item) => {
            const active = currentRatio === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectRatio(item.id)}
                className={cn(
                  "min-h-11 min-w-11 flex-auto rounded-lg border px-1",
                  INTERACTIVE_TRANSITION,
                  FOCUS_RING,
                  active
                    ? "border-accent bg-accent text-on-accent underline decoration-2 underline-offset-4"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        {showSafeMargins === undefined && (
          <button
            type="button"
            aria-pressed={marginsVisible}
            disabled={!isVisible}
            onClick={() => setInternalMargins((current) => !current)}
            className={cn(
              "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-1 disabled:opacity-60",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
              marginsVisible
                ? "border-accent bg-accent-soft text-fg underline decoration-2 underline-offset-4"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <ActionIcon icon={Scan} glyph="guides" size={17} className="hidden @[284px]:block" />
            {bt("안전선", "Margins")}
          </button>
        )}
        <button
          type="button"
          aria-pressed={closesGuide ? undefined : isVisible}
          aria-label={closesGuide
            ? bt("휴대폰 미리보기 닫기", "Close phone preview")
            : isVisible ? bt("시야 마스크 켜짐", "Mask on") : bt("시야 마스크 꺼짐", "Mask off")}
          onClick={handleToggle}
          className={cn(
            "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg hover:bg-raised @[640px]:order-last",
            INTERACTIVE_TRANSITION,
            FOCUS_RING,
          )}
        >
          {closesGuide ? <X size={18} aria-hidden /> : isVisible ? <Eye size={18} aria-hidden /> : <EyeOff size={18} aria-hidden />}
        </button>

        <div className="flex min-w-0 basis-full flex-wrap items-center justify-between gap-1 @[640px]:basis-auto">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 px-1 @[640px]:flex-none @[640px]:flex-row @[640px]:items-center @[640px]:gap-2">
            <span aria-live="polite" className="inline-flex items-center gap-1">
              <ActionIcon icon={Smartphone} glyph="phone" size={17} className="hidden shrink-0 @[310px]:block" />
              {position}
            </span>
            <span className="sr-only font-medium text-fg-2 @[960px]:not-sr-only">
              Y {Math.round(geometry.windowTop)}–{Math.round(geometry.windowBottom)}px · {bt("한 화면", "One screen")} {geometry.viewHeightCanvasPx}px
            </span>
            {oversizedPanels.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <AlertTriangle size={13} aria-hidden className="text-warn" />
                {formatI18nTemplate(bt("긴 컷 {count}건", "Tall panels · {count}"), { count: oversizedPanels.length })}
              </span>
            )}
          </div>
          <label className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-card px-1 font-medium text-fg-2">
            <span>{bt("농도", "Opacity")}</span>
            <input
              type="range"
              min={20}
              max={85}
              value={Math.round(currentOpacity * 100)}
              aria-label={bt("가림막 농도", "Mask opacity")}
              aria-valuetext={`${Math.round(currentOpacity * 100)}%`}
              onChange={(event) => handleOpacityChange(Number(event.target.value) / 100)}
              className={cn("h-11 w-16 min-w-11 accent-accent @[380px]:w-24", FOCUS_RING)}
            />
            <span className="w-8 text-right font-semibold text-fg">{Math.round(currentOpacity * 100)}%</span>
          </label>
        </div>
      </div>
    </div>
  );
}

export default StudioWebtoonViewAreaOverlay;
