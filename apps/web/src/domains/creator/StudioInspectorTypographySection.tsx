/**
 * Text typography — split into three disclosures (UX 감사 2026-09-02 §5.8 텍스트 선택).
 *
 * One 타이포그래피 section used to fold ~15 controls into a single block: tidy while
 * closed, a wall again the moment it opened. The controls now sit under the headings a
 * type tool uses — 글꼴 (family, custom fonts, size, weight, italic), 외형 (outline,
 * shadow) and 고급 조판 (effects, curved text) — and the paragraph controls (alignment,
 * vertical writing, letter/line spacing) live in the 문단 section next door
 * (`StudioInspectorSelectionSection`, `element.text-align`) so alignment is exposed
 * once, not twice.
 *
 * `element.typography` keeps its id: search rows and menu deep links land on the 글꼴
 * block, which is where "typography" starts.
 *
 * 역공학 근거(REA evidence_id):
 * - ev_ddb41ced2767b5780b22fb835ba93870d61c17a55583bf40f277aef4d9b6ef68
 * - ev_4571415adae1548e2078cdaf17fdc17fc7b43d1c9bdbbb5a58461c885bbdd64d
 */
import { Bold, Italic } from "lucide-react";
import { Suspense, useEffect, useRef } from "react";

import { toggleDynamicText } from "./lettering/studio-dynamic-text";
import { cycleLastGlyph, glyphChoicesFor } from "./lettering/studio-glyph-palette";
import { studioTextBaselineShiftPx, type StudioTextDominantBaseline } from "./lettering/studio-text-baseline-shift";
import {
  STUDIO_TEXT_SCALE_RATIO_RANGE,
  readStudioTextBoxStyleFromElement,
  toStudioTextBoxStyleElementPatch,
} from "./lettering/studio-text-box-style";
import { copyTextCharacterStyle, peekTextCharacterStyle } from "./lettering/studio-text-style-clipboard";
import { getTextShapeFlowState, type TextFlowShapeOption } from "./lettering/studio-text-shape-flow";
import { StudioGlyphOffsetControls } from "./lettering/StudioGlyphOffsetControls";
import { StudioTextShapeFlowSelect } from "./lettering/StudioTextShapeFlowSelect";
import { StudioTextRangeFormatControls } from "./lettering/StudioTextRangeFormatControls";
import { StudioTextStylePresetControls } from "./lettering/StudioTextStylePresetControls";
import { BRAND_KIT_FONTS, DEFAULT_BRAND_KIT_FONT } from "./workspace/brand-kit";
import {
  StudioCustomFontsPanel,
} from "./studio-page-lazy-ui";
import { StudioPresetFontPreload } from "./workspace/preset-font-loading";
import { StudioAdvancedTypographyControls } from "./lettering/StudioAdvancedTypographyControls";
import { TypographyConceptIcon } from "./components/StudioDrawingConceptIcons";
import { StudioColorField } from "./color/StudioColorField";
import { StudioInspectorSection } from "./StudioInspectorSection";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";

import type { BubbleEl, El, TextEl } from "./studio-element-model";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";

interface StudioInspectorTypographySectionProps {
  selected: TextEl | BubbleEl;
  patchEl: (id: string, patch: Partial<El>) => void;
  flowShapes?: readonly TextFlowShapeOption[];
  recentColors?: readonly string[];
  documentColors?: readonly string[];
  onEnsureRecentColorsLoaded?: () => void;
  onRememberColor?: (color: string) => void;
  previewColorPatch?: (id: string, patch: Partial<El>, key: string) => void;
  onFinishColorPreview?: () => void;
  onRequestColorSample?: (applyColor: (color: string) => void) => void;
}

const SLIDER_CLASS = "w-24 accent-accent cursor-pointer sm:w-28 h-2";

function countActiveAppearance(selected: TextEl): number {
  const boxStyle = readStudioTextBoxStyleFromElement(selected);
  return (
    (selected.stroke ? 1 : 0) +
    (selected.shadowColor ? 1 : 0) +
    (boxStyle.textBackgroundEnabled ? 1 : 0)
  );
}

export function StudioInspectorTypographySection({
  selected,
  patchEl,
  flowShapes = [],
  recentColors = [],
  documentColors = [],
  onEnsureRecentColorsLoaded,
  onRememberColor,
  previewColorPatch,
  onFinishColorPreview,
  onRequestColorSample,
}: StudioInspectorTypographySectionProps) {
  const t = useT();
  const fontSize = selected.type === "text" ? selected.fontSize : selected.fontSize ?? 24;
  const fsVal = selected.fontStyle ?? "bold";
  const isBold = fsVal.includes("bold");
  const isItalic = fsVal.includes("italic");
  const text = selected.type === "text" ? selected : null;
  const shapeFlowLinked = text !== null && getTextShapeFlowState(text, flowShapes).linked;
  const textBoxStyle = readStudioTextBoxStyleFromElement(selected);
  const lastStrokeRef = useRef({
    color: text?.stroke || "#ffffff",
    width: text?.strokeWidth && text.strokeWidth > 0 ? text.strokeWidth : 3,
  });
  const lastShadowRef = useRef({
    color: text?.shadowColor || "#000000",
    blur: text?.shadowBlur ?? 5,
    offsetX: text?.shadowOffsetX ?? 3,
    offsetY: text?.shadowOffsetY ?? 3,
    opacity: text?.shadowOpacity ?? 0.6,
  });
  useEffect(() => {
    if (!text?.stroke) return;
    lastStrokeRef.current = {
      color: text.stroke,
      width: text.strokeWidth && text.strokeWidth > 0 ? text.strokeWidth : 3,
    };
  }, [text?.stroke, text?.strokeWidth]);
  useEffect(() => {
    if (!text?.shadowColor) return;
    lastShadowRef.current = {
      color: text.shadowColor,
      blur: text.shadowBlur ?? 5,
      offsetX: text.shadowOffsetX ?? 3,
      offsetY: text.shadowOffsetY ?? 3,
      opacity: text.shadowOpacity ?? 0.6,
    };
  }, [
    text?.shadowBlur,
    text?.shadowColor,
    text?.shadowOffsetX,
    text?.shadowOffsetY,
    text?.shadowOpacity,
  ]);

  return (
    <>
      <StudioInspectorSection sectionId="element.typography" loadingLabel={t("studio.canvas.panelLoading.typographyFont", "글꼴을 여는 중...")}>
        <div className="mt-2">
          <p className="mb-1 text-xs font-medium text-fg-3">글꼴</p>
          <StudioPresetFontPreload />
          <div className="flex flex-wrap gap-1">
            {BRAND_KIT_FONTS.map((f) => (
              <button
                key={f.label}
                type="button"
                onClick={() => patchEl(selected.id, { font: f.value } as Partial<El>)}
                style={{ fontFamily: f.value }}
                data-inspector-priority="advanced"
                data-inspector-control-id={`typography.font.${f.label}`}
                className={cn(
                  "rounded-md border px-2 py-1 text-xs",
                  (selected.font ?? DEFAULT_BRAND_KIT_FONT) === f.value
                    ? "border-accent/60 bg-accent-soft/50 text-fg"
                    : "border-line text-fg-2 hover:bg-raised"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs leading-5 text-fg-3 [word-break:keep-all]">
            기본 글꼴은 상업 사용이 가능한 라이선스(OFL 등)예요. 최종 조건은 글꼴별 라이선스를 확인해 주세요. 직접 올린 글꼴의 상업·임베딩 권한은 본인이 확인해야 해요.
          </p>
        </div>
        <div className="mt-3 border-t border-line/30 pt-3">
          <StudioCustomFontsPanel
            canApplyFont
            onApplyFont={(font) => patchEl(selected.id, { font } as Partial<El>)}
          />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-sm text-fg-2">
          글자 크기
          <div className="flex items-center gap-1">
            {[-4, 4].map((d) => (
              <button
                key={d}
                type="button"
                aria-label={d < 0 ? "글자 작게" : "글자 크게"}
                data-inspector-priority="advanced"
                data-inspector-control-id={d < 0 ? "typography.size.decrease" : "typography.size.increase"}
                onClick={() => {
                  patchEl(selected.id, { fontSize: Math.max(12, Math.min(96, fontSize + d)) } as Partial<El>);
                }}
                className="grid size-7 place-items-center rounded-md border border-line text-fg-2 hover:bg-raised"
              >
                {d < 0 ? "−" : "+"}
              </button>
            ))}
            <span className="w-7 text-center text-xs tabular-nums text-fg-3">
              {fontSize}
            </span>
          </div>
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2 text-sm text-fg-2">
          스타일
          <div className="flex gap-0.5 rounded-lg border border-line bg-panel p-0.5">
            <button
              type="button"
              aria-pressed={isBold}
              data-inspector-priority="advanced"
              data-inspector-control-id="typography.bold"
              onClick={() => {
                let nextStyle: "normal" | "bold" | "italic" | "bold italic";
                if (isBold) {
                  nextStyle = isItalic ? "italic" : "normal";
                } else {
                  nextStyle = isItalic ? "bold italic" : "bold";
                }
                patchEl(selected.id, { fontStyle: nextStyle } as Partial<El>);
              }}
              className={cn(
                "grid size-7 place-items-center rounded transition-colors cursor-pointer",
                isBold ? "bg-accent/20 text-accent font-bold border border-accent/35" : "text-fg-3 hover:bg-raised hover:text-fg-2"
              )}
              title="굵게"
            >
              <Bold size={14} aria-hidden />
            </button>
            <button
              type="button"
              aria-pressed={isItalic}
              data-inspector-priority="advanced"
              data-inspector-control-id="typography.italic"
              onClick={() => {
                let nextStyle: "normal" | "bold" | "italic" | "bold italic";
                if (isItalic) {
                  nextStyle = isBold ? "bold" : "normal";
                } else {
                  nextStyle = isBold ? "bold italic" : "italic";
                }
                patchEl(selected.id, { fontStyle: nextStyle } as Partial<El>);
              }}
              className={cn(
                "grid size-7 place-items-center rounded transition-colors cursor-pointer",
                isItalic ? "bg-accent/20 text-accent font-bold border border-accent/35" : "text-fg-3 hover:bg-raised hover:text-fg-2"
              )}
              title="기울임꼴"
            >
              <Italic size={14} aria-hidden />
            </button>
          </div>
        </div>
        <details className="mt-2.5 rounded-lg border border-line/60 bg-card/45 p-2 [word-break:keep-all]">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:text-fg">
            <span>글자 가로·세로 비율</span>
            <span className="text-xs tabular-nums text-fg-3">
              {textBoxStyle.textHorizontalRatio}% × {textBoxStyle.textVerticalRatio}%
            </span>
          </summary>
          <p className="mt-1 text-xs text-fg-3">100%가 기본 글꼴 모양이에요. 좁은 칸엔 가로 너비만 살짝 줄여 맞춰 보세요.</p>
          <div className="mt-2 space-y-2">
            <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
              <span>가로 너비 비율 (자폭)</span>
              <span className="flex items-center gap-2">
                <input
                  type="range"
                  aria-label="가로 너비 비율"
                  min={STUDIO_TEXT_SCALE_RATIO_RANGE.min}
                  max={STUDIO_TEXT_SCALE_RATIO_RANGE.max}
                  step={STUDIO_TEXT_SCALE_RATIO_RANGE.step}
                  value={textBoxStyle.textHorizontalRatio}
                  data-inspector-priority="advanced"
                  data-inspector-control-id="typography.scale.horizontal"
                  onChange={(e) =>
                    patchEl(
                      selected.id,
                      toStudioTextBoxStyleElementPatch(selected.id, {
                        textHorizontalRatio: Number(e.currentTarget.value),
                      }),
                    )
                  }
                  className={SLIDER_CLASS}
                />
                <span className="w-10 text-right tabular-nums text-fg-3">
                  {textBoxStyle.textHorizontalRatio}%
                </span>
              </span>
            </label>
            <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
              <span>세로 높이 비율 (장평)</span>
              <span className="flex items-center gap-2">
                <input
                  type="range"
                  aria-label="세로 높이 비율"
                  min={STUDIO_TEXT_SCALE_RATIO_RANGE.min}
                  max={STUDIO_TEXT_SCALE_RATIO_RANGE.max}
                  step={STUDIO_TEXT_SCALE_RATIO_RANGE.step}
                  value={textBoxStyle.textVerticalRatio}
                  data-inspector-priority="advanced"
                  data-inspector-control-id="typography.scale.vertical"
                  onChange={(e) =>
                    patchEl(
                      selected.id,
                      toStudioTextBoxStyleElementPatch(selected.id, {
                        textVerticalRatio: Number(e.currentTarget.value),
                      }),
                    )
                  }
                  className={SLIDER_CLASS}
                />
                <span className="w-10 text-right tabular-nums text-fg-3">
                  {textBoxStyle.textVerticalRatio}%
                </span>
              </span>
            </label>
          </div>
        </details>
      </StudioInspectorSection>

      {text ? (
        <StudioInspectorSection
          sectionId="element.typography-appearance"
          activeCount={countActiveAppearance(text)}
          loadingLabel={t("studio.canvas.panelLoading.typographyAppearance", "외형을 여는 중...")}
        >
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-fg-3">글자 외곽선</p>

            <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
              외곽선 사용
              <input
                type="checkbox"
                checked={!!text.stroke}
                aria-label="글자 외곽선 사용"
                data-inspector-priority="advanced"
                data-inspector-control-id="typography.stroke"
                onChange={(e) => {
                  const hasStroke = e.target.checked;
                  if (!hasStroke && text.stroke) {
                    lastStrokeRef.current = {
                      color: text.stroke,
                      width:
                        text.strokeWidth && text.strokeWidth > 0
                          ? text.strokeWidth
                          : 3,
                    };
                  }
                  patchEl(text.id, {
                    stroke: hasStroke ? lastStrokeRef.current.color : undefined,
                    strokeWidth: hasStroke ? lastStrokeRef.current.width : 0,
                  } as Partial<El>);
                }}
                className="size-4 accent-accent cursor-pointer"
              />
            </div>

            {!!text.stroke && (
              <>
                <StudioColorField
                  label="외곽선 색상"
                  value={text.stroke ?? null}
                  fallbackColor="#ffffff"
                  purpose="stroke"
                  recentColors={recentColors}
                  documentColors={documentColors}
                  controlId="typography.stroke.color"
                  onChange={(color) =>
                    patchEl(text.id, {
                      stroke: color ?? undefined,
                      strokeWidth: color ? text.strokeWidth || 3 : 0,
                    } as Partial<El>)
                  }
                  onPreview={(color) => {
                    const patch = { stroke: color } as Partial<El>;
                    if (previewColorPatch) {
                      previewColorPatch(text.id, patch, `color:${text.id}:stroke`);
                    } else {
                      patchEl(text.id, patch);
                    }
                  }}
                  onUseColor={onRememberColor}
                  onLoadRecentColors={onEnsureRecentColorsLoaded}
                  onInteractionEnd={onFinishColorPreview}
                  onRequestCanvasEyedropper={
                    onRequestColorSample
                      ? () =>
                          onRequestColorSample((color) => {
                            patchEl(text.id, { stroke: color } as Partial<El>);
                            onRememberColor?.(color);
                          })
                      : undefined
                  }
                />

                <label className="flex min-h-11 items-center justify-between gap-2 text-sm text-fg-2">
                  외곽선을 글자 뒤에
                  <input
                    type="checkbox"
                    checked={text.paintOrder !== "fill"}
                    aria-label="외곽선을 글자 뒤에"
                    onChange={(event) => patchEl(text.id, {
                      paintOrder: event.target.checked ? undefined : "fill",
                    } as Partial<El>)}
                    className="size-11 accent-accent cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
                  외곽선 두께
                  <span className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.5}
                      max={16}
                      step={0.5}
                      value={text.strokeWidth ?? 3}
                      data-inspector-priority="advanced"
                      data-inspector-control-id="typography.stroke.width"
                      onChange={(e) => patchEl(text.id, { strokeWidth: Number(e.target.value) } as Partial<El>)}
                      className={SLIDER_CLASS}
                    />
                    <span className="w-8 text-right text-xs tabular-nums text-fg-3">{(text.strokeWidth ?? 3).toFixed(1)}px</span>
                  </span>
                </label>
              </>
            )}
          </div>

          <div className="space-y-2.5 border-t border-line/40 pt-2.5">
            <p className="text-xs font-semibold text-fg-3">글자 그림자</p>

            <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
              그림자 사용
              <input
                type="checkbox"
                checked={!!text.shadowColor}
                aria-label="글자 그림자 사용"
                data-inspector-priority="advanced"
                data-inspector-control-id="typography.shadow"
                onChange={(e) => {
                  const hasShadow = e.target.checked;
                  if (!hasShadow && text.shadowColor) {
                    lastShadowRef.current = {
                      color: text.shadowColor,
                      blur: text.shadowBlur ?? 5,
                      offsetX: text.shadowOffsetX ?? 3,
                      offsetY: text.shadowOffsetY ?? 3,
                      opacity: text.shadowOpacity ?? 0.6,
                    };
                  }
                  patchEl(text.id, {
                    shadowColor: hasShadow ? lastShadowRef.current.color : undefined,
                    shadowBlur: hasShadow ? lastShadowRef.current.blur : undefined,
                    shadowOffsetX: hasShadow ? lastShadowRef.current.offsetX : undefined,
                    shadowOffsetY: hasShadow ? lastShadowRef.current.offsetY : undefined,
                    shadowOpacity: hasShadow ? lastShadowRef.current.opacity : undefined,
                  } as Partial<El>);
                }}
                className="size-4 accent-accent cursor-pointer"
              />
            </div>

            {!!text.shadowColor && (
              <>
                <StudioColorField
                  label="그림자 색상"
                  value={text.shadowColor ?? null}
                  fallbackColor="#000000"
                  purpose="shadow"
                  recentColors={recentColors}
                  documentColors={documentColors}
                  controlId="typography.shadow.color"
                  onChange={(color) =>
                    patchEl(text.id, { shadowColor: color ?? undefined } as Partial<El>)
                  }
                  onPreview={(color) => {
                    const patch = { shadowColor: color } as Partial<El>;
                    if (previewColorPatch) {
                      previewColorPatch(text.id, patch, `color:${text.id}:shadow`);
                    } else {
                      patchEl(text.id, patch);
                    }
                  }}
                  onUseColor={onRememberColor}
                  onLoadRecentColors={onEnsureRecentColorsLoaded}
                  onInteractionEnd={onFinishColorPreview}
                  onRequestCanvasEyedropper={
                    onRequestColorSample
                      ? () =>
                          onRequestColorSample((color) => {
                            patchEl(text.id, { shadowColor: color } as Partial<El>);
                            onRememberColor?.(color);
                          })
                      : undefined
                  }
                />

                {([
                  ["흐림 정도 (Blur)", "shadowBlur", 0, 20, 1, text.shadowBlur ?? 5, "px"],
                  ["가로 오프셋 (X)", "shadowOffsetX", -15, 15, 1, text.shadowOffsetX ?? 3, "px"],
                  ["세로 오프셋 (Y)", "shadowOffsetY", -15, 15, 1, text.shadowOffsetY ?? 3, "px"],
                ] as const).map(([label, key, min, max, step, value, unit]) => (
                  <label key={key} className="flex items-center justify-between gap-2 text-sm text-fg-2">
                    {label}
                    <span className="flex items-center gap-2">
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={value}
                        data-inspector-priority="advanced"
                        data-inspector-control-id={`typography.${key}`}
                        onChange={(e) => patchEl(text.id, { [key]: Number(e.target.value) } as Partial<El>)}
                        className={SLIDER_CLASS}
                      />
                      <span className="w-8 text-right text-xs tabular-nums text-fg-3">{value}{unit}</span>
                    </span>
                  </label>
                ))}

                <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
                  불투명도
                  <span className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={text.shadowOpacity ?? 0.6}
                      data-inspector-priority="advanced"
                      data-inspector-control-id="typography.shadowOpacity"
                      onChange={(e) => patchEl(text.id, { shadowOpacity: Number(e.target.value) } as Partial<El>)}
                      className={SLIDER_CLASS}
                    />
                    <span className="w-8 text-right text-xs tabular-nums text-fg-3">{Math.round((text.shadowOpacity ?? 0.6) * 100)}%</span>
                  </span>
                </label>
              </>
            )}
          </div>

          <button
            type="button"
            className="mt-2 min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
            disabled={glyphChoicesFor(Array.from(text.text).at(-1) ?? "").length < 2}
            onClick={() => patchEl(text.id, { text: cycleLastGlyph(text.text) } as Partial<El>)}
          >
            마지막 글자 다음 모양
          </button>
          <div className="mt-1 grid grid-cols-2 gap-1">
            <button
              type="button"
              className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg"
              onClick={() => copyTextCharacterStyle(text)}
            >
              글자 모양 복사
            </button>
            <button
              type="button"
              className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
              disabled={!peekTextCharacterStyle()}
              onClick={() => {
                const style = peekTextCharacterStyle();
                if (style) patchEl(text.id, style as Partial<El>);
              }}
            >
              글자 모양 붙이기
            </button>
          </div>
          <StudioTextStylePresetControls
            text={text}
            onApply={(patch) => patchEl(text.id, patch as Partial<El>)}
          />
          <StudioTextRangeFormatControls
            key={`range:${text.id}`}
            text={text}
            onChange={(rangeFormats) => patchEl(text.id, { rangeFormats } as Partial<El>)}
          />
          <StudioGlyphOffsetControls
            key={text.id}
            text={text}
            onChange={(glyphOffsets) => patchEl(text.id, { glyphOffsets } as Partial<El>)}
          />

          <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
            <span>글자 기준</span>
            <select
              value={text.dominantBaseline ?? "alphabetic"}
              aria-label="글자 기준"
              data-testid="text-dominant-baseline"
              className="min-h-11 rounded border border-line bg-card px-2 text-xs text-fg"
              onChange={(event) => {
                const next = event.target.value as StudioTextDominantBaseline;
                patchEl(text.id, {
                  dominantBaseline: next === "alphabetic" ? undefined : next,
                } as Partial<El>);
              }}
            >
              <option value="alphabetic">알파벳</option>
              <option value="ideographic">표의</option>
              <option value="central">가운데</option>
              <option value="hanging">매달림</option>
            </select>
          </label>
          <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
            <span>섞인 글자 기준</span>
            <select
              value={text.alignmentBaseline ?? ""}
              aria-label="섞인 글자 기준"
              data-testid="text-alignment-baseline"
              className="min-h-11 rounded border border-line bg-card px-2 text-xs text-fg"
              onChange={(event) => {
                const next = event.target.value;
                patchEl(text.id, {
                  alignmentBaseline: next === "alphabetic" || next === "central" || next === "hanging" ? next : undefined,
                } as Partial<El>);
              }}
            >
              <option value="">글자 기준 따르기</option>
              <option value="alphabetic">알파벳</option>
              <option value="central">가운데</option>
              <option value="hanging">매달림</option>
            </select>
          </label>
          <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]" title="글자 줄의 기준 높이선에서 위(+)·아래(−)로 위치를 옮겨 작은 첨자나 글자 높낮이 변화를 줘요">
            <span className="inline-flex items-center gap-1.5">
              <TypographyConceptIcon kind="baseline" />
              <span>글자 높이 이동 (기준선)</span>
            </span>
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={-80}
                max={80}
                step={1}
                value={studioTextBaselineShiftPx(text.baselineShift)}
                aria-label="글자 높이 이동"
                data-testid="text-baseline-shift"
                onChange={(event) => {
                  const next = studioTextBaselineShiftPx(Number(event.target.value));
                  patchEl(text.id, { baselineShift: next === 0 ? undefined : next } as Partial<El>);
                }}
                className="h-11 w-28 accent-accent"
              />
              <span className="w-12 text-right tabular-nums text-fg-3">{studioTextBaselineShiftPx(text.baselineShift)}px</span>
            </span>
          </label>
          <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]" title="글상자·말풍선 크기를 바꿀 때 줄바꿈과 배치를 자동으로 맞춰줘요">
            <span>자동 줄맞춤 (동적 글자)</span>
            <input
              type="checkbox"
              checked={text.dynamicText === true}
              aria-label="동적 글자"
              data-testid="text-dynamic-toggle"
              onChange={() => patchEl(text.id, toggleDynamicText(text) as Partial<El>)}
            />
          </label>
          <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
            <span>원 안에 글자 흘리기</span>
            <input
              type="checkbox"
              checked={text.flowInsideCircle === true}
              disabled={text.vertical === true || shapeFlowLinked}
              aria-label="원 안에 글자 흘리기"
              data-testid="text-flow-in-circle"
              onChange={(event) => patchEl(text.id, { flowInsideCircle: event.target.checked } as Partial<El>)}
            />
          </label>
          {(text.flowInsideCircle === true || text.flowInsideTriangle === true) && text.vertical !== true ? (
            <label className="mt-1 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
              <span>{text.flowInsideTriangle ? "삼각형 높이" : "타원 높이"}</span>
              <input
                type="range"
                min={Math.max(8, text.fontSize)}
                max={Math.max(text.width * 2, text.fontSize + 8)}
                aria-label={text.flowInsideTriangle ? "삼각형 높이" : "타원 높이"}
                value={text.flowEllipseHeight ?? text.width}
                disabled={shapeFlowLinked}
                className="h-11 w-28 accent-accent"
                onChange={(event) => {
                  const next = Number(event.target.value);
                  patchEl(text.id, {
                    flowEllipseHeight: Math.abs(next - text.width) < 1 ? undefined : next,
                  } as Partial<El>);
                }}
              />
            </label>
          ) : null}
          <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
            <span>삼각형 안에 글자 흘리기</span>
            <input
              type="checkbox"
              checked={text.flowInsideTriangle === true}
              disabled={text.vertical === true || shapeFlowLinked}
              aria-label="삼각형 안에 글자 흘리기"
              data-testid="text-flow-in-triangle"
              onChange={(event) => patchEl(text.id, { flowInsideTriangle: event.target.checked } as Partial<El>)}
            />
          </label>
          <StudioTextShapeFlowSelect text={text} flowShapes={flowShapes} patchEl={patchEl} />
          <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
            <span>상자 안에서 줄바꿈</span>
            <input
              type="checkbox"
              checked={text.wrapInBox === true}
              disabled={shapeFlowLinked}
              aria-label="상자 안에서 줄바꿈"
              data-testid="text-wrap-in-box"
              onChange={(event) => patchEl(text.id, { wrapInBox: event.target.checked } as Partial<El>)}
            />
          </label>

          <details className="mt-2.5 rounded-lg border border-line/60 bg-card/45 p-2 [word-break:keep-all]">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:text-fg">
              <span>글자 배경 상자</span>
              <span className="text-xs tabular-nums text-fg-3">
                {textBoxStyle.textBackgroundEnabled
                  ? `${Math.round(textBoxStyle.textBackgroundAlpha * 100)}%`
                  : "꺼짐"}
              </span>
            </summary>
            <div className="mt-2 space-y-2">
              <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                <span>배경 상자 사용</span>
                <input
                  type="checkbox"
                  checked={textBoxStyle.textBackgroundEnabled}
                  aria-label="글자 배경 상자 사용"
                  data-inspector-priority="advanced"
                  data-inspector-control-id="typography.background.enabled"
                  onChange={(e) =>
                    patchEl(
                      text.id,
                      toStudioTextBoxStyleElementPatch(text.id, {
                        textBackgroundEnabled: e.currentTarget.checked,
                      }),
                    )
                  }
                  className="size-4 cursor-pointer accent-accent"
                />
              </label>
              {textBoxStyle.textBackgroundEnabled && (
                <>
                  <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                    <span>배경 상자 색상</span>
                    <input
                      type="color"
                      aria-label="글자 배경 상자 색상"
                      value={textBoxStyle.textBackgroundColor}
                      data-inspector-priority="advanced"
                      data-inspector-control-id="typography.background.color"
                      onChange={(e) =>
                        patchEl(
                          text.id,
                          toStudioTextBoxStyleElementPatch(text.id, {
                            textBackgroundColor: e.currentTarget.value,
                          }),
                        )
                      }
                      className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent"
                    />
                  </label>
                  <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                    <span>배경 불투명도</span>
                    <span className="flex items-center gap-2">
                      <input
                        type="range"
                        aria-label="글자 배경 불투명도"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={textBoxStyle.textBackgroundAlpha}
                        data-inspector-priority="advanced"
                        data-inspector-control-id="typography.background.alpha"
                        onChange={(e) =>
                          patchEl(
                            text.id,
                            toStudioTextBoxStyleElementPatch(text.id, {
                              textBackgroundAlpha: Number(e.currentTarget.value),
                            }),
                          )
                        }
                        className={SLIDER_CLASS}
                      />
                      <span className="w-10 text-right tabular-nums text-fg-3">
                        {Math.round(textBoxStyle.textBackgroundAlpha * 100)}%
                      </span>
                    </span>
                  </label>
                </>
              )}
            </div>
          </details>
        </StudioInspectorSection>
      ) : null}

      {text ? <StudioAdvancedTypographyControls text={text} patchEl={patchEl} /> : null}
    </>
  );
}
