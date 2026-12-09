import { useId, useMemo, useState, type ReactElement } from "react";

import { resolveStudioStampBrushKind } from "./studio-brush-stamp-engine";
import {
  evaluateBrushTextureLongStrokeComparison,
  STUDIO_BRUSH_SPACING_PRESETS,
  type BrushTextureComparisonSampleStrip,
} from "./studio-brush-texture-spacing-parity";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioBrushTextureSpacingComparisonCardProps {
  readonly brushId: string;
  readonly strokeWidth: number;
  readonly color: string;
  readonly spacingRatio: number | null | undefined;
  readonly grainAmount?: number;
  readonly onSpacingRatioChange?: (nextRatio: number) => void;
  readonly className?: string;
}

/** 같은 간격 계산의 붓자국을 그린다. 원고의 실제 재질 렌더와 구분하는 도식이다. */
function SpacingDiagram({ strip, color, label }: {
  readonly strip: BrushTextureComparisonSampleStrip;
  readonly color: string;
  readonly label?: string;
}) {
  return <svg viewBox={strip.zoomScale > 1 ? "40 6 76 36" : "0 0 184 48"}
    className="block h-12 w-full overflow-hidden rounded text-fg" focusable="false"
    role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    data-studio-spacing-diagram={strip.id} data-preview-kind="schematic">
    {strip.dabs.map((dab) => <circle key={dab.index} cx={dab.x} cy={dab.y}
      r={Math.max(1.2, Math.min(9, dab.radius * 0.72))} fill={color || "currentColor"}
      fillOpacity={Math.max(0.14, Math.min(0.92, dab.alpha))} />)}
  </svg>;
}

export function StudioBrushTextureSpacingComparisonCard({
  brushId, strokeWidth, color, spacingRatio, grainAmount = 0.32,
  onSpacingRatioChange, className,
}: StudioBrushTextureSpacingComparisonCardProps): ReactElement {
  const bt = useBilingual("studio.brushSpacing");
  const panelId = useId();
  const [selectedStripId, setSelectedStripId] = useState<BrushTextureComparisonSampleStrip["id"]>("zoom-100");
  const stampKind = resolveStudioStampBrushKind(brushId);
  const resolvedKind = stampKind ?? "charcoal";
  const sampleSize = Math.max(6, Math.min(28, strokeWidth));
  const editable = Boolean(onSpacingRatioChange);
  const comparison = useMemo(() => evaluateBrushTextureLongStrokeComparison({
    kind: resolvedKind, brushSizeDocumentPx: sampleSize, spacingRatio, grainAmount,
  }), [grainAmount, resolvedKind, sampleSize, spacingRatio]);
  // 색상·선택 배율 변경 때는 다시 계산하지 않는다. 문서에 설정을 적용하는 것은 아래의 명시적 누름뿐이다.
  const presetSamples = useMemo(() => editable ? STUDIO_BRUSH_SPACING_PRESETS.map((preset) => ({
    preset,
    strip: evaluateBrushTextureLongStrokeComparison({
      kind: resolvedKind, brushSizeDocumentPx: sampleSize, spacingRatio: preset.spacingRatio, grainAmount,
    }).strips[0],
  })) : [], [editable, grainAmount, resolvedKind, sampleSize]);
  const activeStrip = comparison.strips.find((strip) => strip.id === selectedStripId) ?? comparison.strips[0];
  const effectivePct = Math.round(comparison.spacing.effectiveSpacingRatio * 100);
  const presetCopy = {
    dense: { label: bt("촘촘 10%", "Dense 10%"), detail: bt("매끈하게 이어지는 붓자국", "Closely connected dabs") },
    balanced: { label: bt("균형 18%", "Balanced 18%"), detail: bt("간격과 질감의 균형", "Balanced spacing and texture") },
    textured: { label: bt("결 강조 26%", "Textured 26%"), detail: bt("붓자국 사이로 보이는 종이 결", "Paper showing between dabs") },
  };
  const stripCopy = {
    "zoom-100": { label: bt("100% 기준", "100% reference"), short: "100%" },
    "zoom-250": { label: bt("250% 확대", "250% zoom"), short: "250%" },
    "long-2400": { label: bt("긴 획 끝단", "Long stroke end"), short: bt("긴 획", "Long stroke") },
  };

  return <section aria-label={bt("브러시 텍스처·간격 비교 샘플", "Brush texture and spacing samples")}
    data-studio-brush-texture-comparison="true"
    className={cx("space-y-2 border-t border-line pt-3 [word-break:keep-all]", className)}>
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-semibold text-fg">{bt("간격", "Spacing")}</span>
      <output className="text-sm font-semibold tabular-nums text-fg" aria-label={bt("도식 간격", "Diagram spacing")}>{effectivePct}%</output>
    </div>
    <p className="text-xs text-fg-2">{stampKind
      ? bt("붓자국 간격 도식", "Dab spacing diagram")
      : bt("목탄으로 보는 간격 도식", "Spacing diagram using charcoal")}</p>
    {comparison.spacing.clampedForTextureContinuity ? <p role="status" className="rounded-md border border-warn px-2 py-1.5 text-xs text-fg">
      {bt("질감이 끊기지 않도록 도식 간격을 28%로 제한해요.", "The diagram limits spacing to 28% to keep the texture connected.")}
    </p> : null}

    {onSpacingRatioChange ? <div role="group" aria-label={bt("브러시 간격 프리셋", "Brush spacing presets")} className="grid grid-cols-3 gap-1.5">
      {presetSamples.map(({ preset, strip }) => {
        const active = Math.abs(comparison.spacing.effectiveSpacingRatio - preset.spacingRatio) < 0.015;
        return <button key={preset.id} type="button" aria-pressed={active}
          data-studio-brush-spacing-preset={preset.id} onClick={() => onSpacingRatioChange(preset.spacingRatio)}
          title={presetCopy[preset.id].detail}
          className={cx("min-h-11 min-w-11 rounded-lg border px-1.5 pb-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}>
          {strip ? <SpacingDiagram strip={strip} color={color} /> : null}
          <span>{presetCopy[preset.id].label}</span>
        </button>;
      })}
    </div> : activeStrip ? <SpacingDiagram strip={activeStrip} color={color} label={bt("현재 간격 도식", "Current spacing diagram")} /> : null}

    <details data-studio-brush-spacing-inspection="true">
      <summary className="list-item min-h-11 cursor-pointer py-3 text-xs font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        {bt("확대·계산 보기", "Inspect spacing")}
      </summary>
      <div role="tablist" aria-label={bt("텍스처·간격 비교 샘플 배율", "Texture and spacing sample views")} className="grid grid-cols-3 gap-1.5">
        {comparison.strips.map((strip, index) => <button key={strip.id} type="button" role="tab"
          id={`${panelId}-${strip.id}`} aria-controls={panelId} aria-selected={strip.id === activeStrip?.id}
          aria-label={stripCopy[strip.id].label} tabIndex={strip.id === activeStrip?.id ? 0 : -1}
          data-studio-texture-strip-tab={strip.id} onClick={() => setSelectedStripId(strip.id)}
          onKeyDown={(event) => {
            const nextIndex = event.key === "ArrowRight" ? (index + 1) % comparison.strips.length
              : event.key === "ArrowLeft" ? (index - 1 + comparison.strips.length) % comparison.strips.length
                : event.key === "Home" ? 0 : event.key === "End" ? comparison.strips.length - 1 : null;
            if (nextIndex === null) return;
            const next = comparison.strips[nextIndex];
            if (!next) return;
            event.preventDefault();
            setSelectedStripId(next.id);
            event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-studio-texture-strip-tab="${next.id}"]`)?.focus();
          }}
          className={cx("min-h-11 min-w-11 rounded-lg border px-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
            strip.id === activeStrip?.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2")}>
          {stripCopy[strip.id].short}
        </button>)}
      </div>
      {activeStrip ? <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${activeStrip.id}`} className="py-2">
        <SpacingDiagram strip={activeStrip} color={color} label={bt(`${stripCopy[activeStrip.id].label} 간격 도식`, `${stripCopy[activeStrip.id].label} spacing diagram`)} />
        <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-2">
          <div><dt className="inline">{bt("문서 간격", "Document spacing")} </dt><dd className="inline tabular-nums">{comparison.spacing.spacingDocumentPx.toFixed(1)}px</dd></div>
          <div><dt className="inline">{bt("확대 오차", "Zoom drift")} </dt><dd className="inline tabular-nums">{comparison.zoomDriftMaxDocPx.toFixed(1)}px</dd></div>
          <div><dt className="inline">{bt("붓자국", "Dabs")} </dt><dd className="inline tabular-nums">{activeStrip.dabs.length}</dd></div>
        </dl>
      </div> : null}
    </details>
  </section>;
}
