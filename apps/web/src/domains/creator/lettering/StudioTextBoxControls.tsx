import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_TEXT_SCALE_RATIO_RANGE, type StudioTextBoxStyle } from "./studio-text-box-style";

const FOLD = "mt-2.5 rounded-lg border border-line/60 bg-card/45 p-2 [word-break:keep-all]";
const HEAD = "flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:text-fg";
const ROW = "flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2";

interface TextBoxControlsProps {
  readonly style: StudioTextBoxStyle;
  /** 다른 도형 안에 흘린 글은 그 도형이 자리를 정하므로 상자와 비율을 쓰지 않는다. */
  readonly disabled: boolean;
  readonly onChange: (patch: Partial<StudioTextBoxStyle>) => void;
}

function Slider({ label, name, value, shown, controlId, disabled, min, max, step, onChange }: {
  readonly label: string; readonly name: string; readonly value: number; readonly shown: string; readonly controlId: string; readonly disabled: boolean;
  readonly min: number; readonly max: number; readonly step: number; readonly onChange: (value: number) => void;
}) {
  return (
    <label className={ROW}>
      <span>{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="range" aria-label={name} min={min} max={max} step={step} value={value} disabled={disabled}
          data-inspector-priority="advanced" data-inspector-control-id={controlId}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
          className="w-24 accent-accent cursor-pointer sm:w-28 h-2"
        />
        <span className="w-10 text-right tabular-nums text-fg-3">{shown}</span>
      </span>
    </label>
  );
}

/** 글자의 가로·세로 비율. 가로 비율이 장평이다. */
export function StudioGlyphRatioControls({ style, disabled, onChange }: TextBoxControlsProps) {
  const bt = useBilingual("studio.textBox");
  const { textHorizontalRatio: across, textVerticalRatio: down } = style;
  return (
    <details className={FOLD}>
      <summary className={HEAD}>
        <span>{bt("글자 가로·세로 비율", "Letter width and height")}</span>
        <span className="text-xs tabular-nums text-fg-3">{across}% × {down}%</span>
      </summary>
      <p className="mt-1 text-xs text-fg-3">
        {bt("100%가 기본 글꼴 모양이에요. 좁은 칸엔 가로 너비만 살짝 줄여 맞춰 보세요.", "100% keeps the font's own shape. For a tight space, narrow the width a little.")}
      </p>
      <div className="mt-2 space-y-2">
        <Slider
          {...STUDIO_TEXT_SCALE_RATIO_RANGE} label={bt("가로 너비 비율 (장평)", "Letter width")} name={bt("가로 너비 비율", "Letter width")}
          value={across} shown={`${across}%`} controlId="typography.scale.horizontal" disabled={disabled}
          onChange={(textHorizontalRatio) => onChange({ textHorizontalRatio })}
        />
        <Slider
          {...STUDIO_TEXT_SCALE_RATIO_RANGE} label={bt("세로 높이 비율", "Letter height")} name={bt("세로 높이 비율", "Letter height")}
          value={down} shown={`${down}%`} controlId="typography.scale.vertical" disabled={disabled}
          onChange={(textVerticalRatio) => onChange({ textVerticalRatio })}
        />
      </div>
    </details>
  );
}

/** 글자 뒤에 까는 색 상자. 스티키 노트의 카드도 이것이다. */
export function StudioTextBackgroundControls({ style, disabled, onChange }: TextBoxControlsProps) {
  const bt = useBilingual("studio.textBox");
  const percent = `${Math.round(style.textBackgroundAlpha * 100)}%`;
  return (
    <details className={FOLD}>
      <summary className={HEAD}>
        <span>{bt("글자 배경 상자", "Box behind the text")}</span>
        <span className="text-xs tabular-nums text-fg-3">{style.textBackgroundEnabled ? percent : bt("꺼짐", "Off")}</span>
      </summary>
      <div className="mt-2 space-y-2">
        <label className={ROW}>
          <span>{bt("배경 상자 사용", "Show the box")}</span>
          <input
            type="checkbox" checked={style.textBackgroundEnabled} disabled={disabled} aria-label={bt("글자 배경 상자 사용", "Show the box behind the text")}
            data-inspector-priority="advanced" data-inspector-control-id="typography.background.enabled"
            onChange={(event) => onChange({ textBackgroundEnabled: event.currentTarget.checked })}
            className="size-4 cursor-pointer accent-accent"
          />
        </label>
        {style.textBackgroundEnabled ? (
          <>
            <label className={ROW}>
              <span>{bt("배경 상자 색상", "Box colour")}</span>
              <input
                type="color" aria-label={bt("글자 배경 상자 색상", "Box colour")} value={style.textBackgroundColor}
                data-inspector-priority="advanced" data-inspector-control-id="typography.background.color"
                onChange={(event) => onChange({ textBackgroundColor: event.currentTarget.value })}
                className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent"
              />
            </label>
            <Slider
              label={bt("배경 불투명도", "Box opacity")} name={bt("글자 배경 불투명도", "Box opacity")} min={0.05} max={1} step={0.05}
              value={style.textBackgroundAlpha} shown={percent} controlId="typography.background.alpha" disabled={disabled}
              onChange={(textBackgroundAlpha) => onChange({ textBackgroundAlpha })}
            />
            <Slider
              label={bt("안쪽 여백", "Padding")} name={bt("글자 배경 안쪽 여백", "Box padding")} min={0} max={48} step={1}
              value={style.textBackgroundPaddingPx} shown={`${style.textBackgroundPaddingPx}px`} controlId="typography.background.padding" disabled={disabled}
              onChange={(textBackgroundPaddingPx) => onChange({ textBackgroundPaddingPx })}
            />
          </>
        ) : null}
      </div>
    </details>
  );
}
