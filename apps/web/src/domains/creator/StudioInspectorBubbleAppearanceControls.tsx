import { Suspense, useEffect, useRef } from "react";

import {
  BUBBLE_OUTLINE_STYLE_OPTIONS,
  normalizeBubbleOutlineStyle,
} from "./lettering/studio-bubble-outline-style";
import { studioBubbleOutlineCopy } from "./lettering/studio-bubble-style-names";
import { BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT } from "./lettering/studio-bubble-text-fit";
import { bubbleAutoShrinkPreview } from "./lettering/studio-bubble-text-runtime";
import { bubbleVariantPatch } from "./lettering/studio-bubble-insert-outline";
import { studioBubbleVariantHint, studioBubbleVariantName } from "./lettering/studio-bubble-variant-names";
import { StudioBubbleVariantGlyph } from "./lettering/StudioBubbleVariantGlyph";
import { BUBBLE_VARIANTS } from "./studio-assets";
import {
  StudioBubbleAutoShrinkPanel,
  StudioBubbleStylePresetPanel,
  StudioGradientEnginePanel,
} from "./studio-page-lazy-ui";
import { StudioColorField } from "./color/StudioColorField";
import { StudioInspectorBubbleShadowControls } from "./StudioInspectorBubbleShadowControls";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";

import type { BubbleEl } from "./studio-element-model";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type BubbleAppearancePatch = Partial<
  Pick<
    BubbleEl,
    | "variant"
    | "customShapePoints"
    | "fill"
    | "textFill"
    | "stroke"
    | "strokeWidth"
    | "strokeStyle"
    | "outlineStyle"
    | "gradient"
    | "autoShrinkText"
    | "autoShrinkMinFontSize"
    | "starAmplitude"
    | "shadowColor"
    | "shadowBlur"
    | "shadowOffsetX"
    | "shadowOffsetY"
    | "shadowOpacity"
    | "font"
  >
>;

export interface StudioInspectorBubbleAppearanceControlsProps {
  readonly recentColors: readonly string[];
  readonly documentColors?: readonly string[];
  readonly selected: BubbleEl;
  readonly webtoonTheme: "classic" | "soft" | "vivid";
  readonly onEnsureRecentColorsLoaded: () => void;
  readonly onPatch: (patch: BubbleAppearancePatch) => void;
  readonly onPreviewPatch?: (patch: BubbleAppearancePatch, key: string) => void;
  readonly onFinishColorPreview?: () => void;
  readonly onRequestColorSample?: (applyColor: (color: string) => void) => void;
  readonly onRememberColor: (color: string) => void;
}

export function StudioInspectorBubbleAppearanceControls({
  recentColors,
  documentColors = [],
  selected,
  webtoonTheme,
  onEnsureRecentColorsLoaded,
  onPatch,
  onPreviewPatch,
  onFinishColorPreview,
  onRequestColorSample,
  onRememberColor,
}: StudioInspectorBubbleAppearanceControlsProps) {
  const t = useT();
  const bt = useBilingual("studio.balloonLook");
  const previewLineHeight =
    selected.lineHeight ??
    (selected.vertical
      ? 1.4
      : webtoonTheme === "soft"
        ? 1.35
        : webtoonTheme === "vivid"
          ? 1.2
          : 1.25);
  const autoShrinkFit = bubbleAutoShrinkPreview(selected, previewLineHeight);
  const previewAppearancePatch = onPreviewPatch ?? ((patch: BubbleAppearancePatch) => onPatch(patch));
  const lastStrokeRef = useRef({
    color: selected.stroke || "#16100c",
    width: selected.strokeWidth && selected.strokeWidth > 0 ? selected.strokeWidth : 3,
  });
  useEffect(() => {
    if (!selected.stroke) return;
    lastStrokeRef.current = {
      color: selected.stroke,
      width: selected.strokeWidth && selected.strokeWidth > 0 ? selected.strokeWidth : 3,
    };
  }, [selected.stroke, selected.strokeWidth]);

  return (
    <>
      <div
        className="mt-2.5 rounded-xl border border-line bg-card p-2.5"
        data-studio-bubble-variant-picker="true"
      >
        <p className="mb-0.5 text-xs font-semibold tracking-tight text-fg-2">
          {bt("모양 바꾸기", "Change shape")}
        </p>
        <p className="mb-2 text-xs leading-snug text-fg-3">
          {bt("대사는 그대로 두고 모양만 바꿔요.", "Keep the words and change the shape.")}
        </p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,4.5rem),1fr))] gap-1">
          {BUBBLE_VARIANTS.map((variant) => {
            const active = selected.variant === variant.id;
            const name = studioBubbleVariantName(bt, variant.id);
            return (
              <button
                key={variant.id}
                type="button"
                title={`${name} — ${studioBubbleVariantHint(bt, variant.id)}`}
                aria-pressed={active}
                onClick={() => onPatch(bubbleVariantPatch(selected, variant.id))}
                className={cn(
                  "flex flex-col items-stretch gap-0.5 rounded-xl border p-1.5 text-left transition-[border-color,background,transform,box-shadow] duration-150 ease-out",
                  active
                    ? "border-accent/50 bg-accent-soft/55 shadow-sm ring-1 ring-accent/25"
                    : "border-line/55 bg-card/80 hover:border-line-strong/50 hover:bg-raised"
                )}
              >
                <span
                  className={cn(
                    "flex h-8 items-center justify-center rounded-lg ring-1",
                    active
                      ? "bg-accent-soft/40 ring-accent/20"
                      : "bg-canvas/40 ring-line/30"
                  )}
                >
                  <StudioBubbleVariantGlyph
                    variant={variant.id}
                    className={cn("h-7 w-full", active ? "text-accent" : "text-fg-2")}
                  />
                </span>
                <span className="text-center text-xs font-semibold text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
                  {name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.bubbleStyle", "말풍선 스타일을 여는 중...")} />}>
        <StudioBubbleStylePresetPanel selected={selected} onApplyPreset={(preset) => onPatch(
          preset.variant ? { ...preset, ...bubbleVariantPatch(selected, preset.variant) } : preset,
        )} />
      </Suspense>

      <div className="mt-2 flex items-center justify-between gap-2 text-sm text-fg-2">
        {bt("배경 투명", "Transparent background")}
        <input
          type="checkbox"
          checked={selected.fill === "transparent"}
          aria-label={bt("말풍선 배경 투명", "Transparent background for the balloon")}
          onChange={(event) =>
            onPatch({ fill: event.currentTarget.checked ? "transparent" : "#ffffff" })
          }
          className="size-4 cursor-pointer accent-accent"
        />
      </div>

      {selected.fill !== "transparent" && (
        <div className="mt-2">
          <StudioColorField
            label={bt("말풍선 색상", "Balloon color")}
            value={selected.fill}
            purpose="bubble-fill"
            recentColors={recentColors}
            documentColors={documentColors}
            onChange={(color) => onPatch({ fill: color ?? "#ffffff" })}
            onPreview={(color) => previewAppearancePatch({ fill: color }, "fill")}
            onUseColor={onRememberColor}
            onLoadRecentColors={onEnsureRecentColorsLoaded}
            onInteractionEnd={onFinishColorPreview}
            onRequestCanvasEyedropper={
              onRequestColorSample
                ? () =>
                    onRequestColorSample((color) => {
                      onPatch({ fill: color });
                      onRememberColor(color);
                    })
                : undefined
            }
          />
        </div>
      )}

      {selected.fill !== "transparent" && (
        <div className="mt-2.5 space-y-2 border-t border-line/40 pt-2.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">
            {bt("그라데이션 채우기", "Gradient fill")}
          </p>
          <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.gradientPanel", "그라데이션 패널을 여는 중...")} />}>
            <StudioGradientEnginePanel
              value={selected.gradient ?? null}
              onChange={(gradient) => onPatch({ gradient: gradient ?? undefined })}
              title={bt("말풍선 그라데이션", "Balloon gradient")}
            />
          </Suspense>
        </div>
      )}

      <div className="mt-2.5 space-y-2.5 border-t border-line/40 pt-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">
          {bt("테두리 설정", "Border")}
        </p>

        <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
          {bt("테두리 직접 설정", "Custom border")}
          <input
            type="checkbox"
            checked={Boolean(selected.stroke)}
            aria-label={bt("말풍선 테두리 직접 설정", "Custom border for the balloon")}
            onChange={(event) => {
              const enabled = event.currentTarget.checked;
              if (!enabled && selected.stroke) {
                lastStrokeRef.current = {
                  color: selected.stroke,
                  width:
                    selected.strokeWidth && selected.strokeWidth > 0
                      ? selected.strokeWidth
                      : 3,
                };
              }
              onPatch({
                stroke: enabled ? lastStrokeRef.current.color : undefined,
                strokeWidth: enabled ? lastStrokeRef.current.width : undefined,
              });
            }}
            className="size-4 cursor-pointer accent-accent"
          />
        </div>

        {selected.stroke && (
          <>
            <StudioColorField
              label={bt("테두리 색상", "Border color")}
              value={selected.stroke}
              purpose="bubble-stroke"
              recentColors={recentColors}
              documentColors={documentColors}
              onChange={(color) => onPatch({ stroke: color ?? undefined })}
              onPreview={(color) => previewAppearancePatch({ stroke: color }, "stroke")}
              onUseColor={onRememberColor}
              onLoadRecentColors={onEnsureRecentColorsLoaded}
              onInteractionEnd={onFinishColorPreview}
              onRequestCanvasEyedropper={
                onRequestColorSample
                  ? () =>
                      onRequestColorSample((color) => {
                        onPatch({ stroke: color });
                        onRememberColor(color);
                      })
                  : undefined
              }
            />

            <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
              {bt("테두리 두께", "Border width")}
              <span className="flex items-center gap-2">
                <input
                  type="range"
                  aria-label={bt("테두리 두께", "Border width")}
                  min={0.5}
                  max={12}
                  step={0.5}
                  value={selected.strokeWidth ?? 3}
                  onChange={(event) =>
                    onPatch({ strokeWidth: Number(event.currentTarget.value) })
                  }
                  className="h-2 w-24 cursor-pointer accent-accent sm:w-28"
                />
                <span className="w-8 text-right text-xs tabular-nums text-fg-3">
                  {(selected.strokeWidth ?? 3).toFixed(1)}px
                </span>
              </span>
            </label>
          </>
        )}

        <div className="space-y-1.5 pt-0.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">
            {bt("외곽선 스타일", "Outline style")}
          </p>
          <div className="flex gap-1.5" role="group" aria-label={bt("말풍선 외곽선 스타일", "Outline style of the balloon")}>
            {BUBBLE_OUTLINE_STYLE_OPTIONS.map((option) => {
              const current = normalizeBubbleOutlineStyle(selected.outlineStyle);
              const copy = studioBubbleOutlineCopy(bt, option);
              const active =
                option.id === "smooth" ? current === undefined : current === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  title={copy.tip}
                  onClick={() =>
                    onPatch({
                      outlineStyle: option.id === "smooth" ? undefined : option.id,
                    })
                  }
                  className={cn(
                    "flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-accent/50 bg-accent-soft/55 text-accent ring-1 ring-accent/25"
                      : "border-line/55 bg-card/80 text-fg-2 hover:border-line-strong/50 hover:bg-raised"
                  )}
                >
                  {copy.label}
                </button>
              );
            })}
          </div>
          <p className="text-xs leading-snug text-fg-3">
            {bt("손그림 스타일은 외곽선을 결정적으로 흔들어 손맛을 더해요(기본 매끈은 벡터 그대로).", "Rough pen and Hand-drawn add a steady, handmade wobble. Smooth keeps the clean vector outline.")}
          </p>
        </div>
      </div>

      <Suspense fallback={<StudioPanelLoading label={bt("글자 맞추기를 여는 중...", "Opening text fit...")} />}>
        <StudioBubbleAutoShrinkPanel
          enabled={Boolean(selected.autoShrinkText)}
          minFontSize={
            selected.autoShrinkMinFontSize ?? BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT
          }
          effectiveFontSize={autoShrinkFit ? Math.round(autoShrinkFit.fontSize) : null}
          overflow={autoShrinkFit?.overflow ?? false}
          onToggleEnabled={(enabled) => onPatch({ autoShrinkText: enabled })}
          onMinFontSizeChange={(fontSize) =>
            onPatch({ autoShrinkMinFontSize: fontSize })
          }
        />
      </Suspense>

      <StudioInspectorBubbleShadowControls
        selected={selected}
        recentColors={recentColors}
        documentColors={documentColors}
        onEnsureRecentColorsLoaded={onEnsureRecentColorsLoaded}
        onPatch={onPatch}
        onPreviewPatch={previewAppearancePatch}
        onFinishColorPreview={onFinishColorPreview}
        onRequestColorSample={onRequestColorSample}
        onRememberColor={onRememberColor}
      />
    </>
  );
}
