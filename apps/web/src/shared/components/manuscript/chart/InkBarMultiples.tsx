import { useId } from "react";
import type { CSSProperties, ReactNode } from "react";

import { PrintDefs } from "../core/PrintDefs";
import { num } from "../core/print-geometry";
import { printTone } from "../core/print-tone";
import { useRoutePlate } from "../core/route-plate";
import type { Bi, PlateId } from "../core/print-types";
import { usePrintCopy } from "../core/use-print-copy";
import { CHART_NARROW_PX, estimateTextWidth, niceAxis } from "./chart-layout";
import { useElementWidth } from "./use-element-width";
import "../core/ms-core.css";
import "./ink-chart.css";

export interface InkBarMetric {
  readonly key: string;
  readonly label: Bi;
  readonly values: readonly number[];
  readonly format: (value: number) => string;
}

export interface InkBarMultiplesProps {
  /** 판(생략하면 지금 화면의 판). */
  readonly plate?: PlateId;
  readonly metrics: readonly InkBarMetric[];
  readonly categories: readonly Bi[];
  /** 판 망점으로 칠할 항목 하나(없으면 모두 먹). */
  readonly emphasisIndex?: number;
  /** 강조 막대를 가리키는 말풍선. 자리가 모자라면 short. */
  readonly emphasisNote?: { readonly full: Bi; readonly short: Bi };
  /** 예/아니오 줄 — 값은 모양(✓ 먹 / – 빈 칸). */
  readonly booleans?: readonly { readonly label: Bi; readonly values: readonly boolean[] }[];
  readonly rowHref?: (index: number) => string;
}

const FONT = 13;
const PANEL_GAP = 32;
/** 마크가 이보다 많으면 낱낱이 초점을 주지 않는다(표 대안이 같은 값을 준다). */
const MAX_FOCUSABLE_MARKS = 12;

/** 바닥은 각지고 끝은 2px 붓끝. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(2, w / 2, h / 2);
  return `M${num(x)} ${num(y)}h${num(w - r)}q${num(r)} 0 ${num(r)} ${num(r)}v${num(h - 2 * r)}q0 ${num(r)} ${num(-r)} ${num(r)}h${num(-(w - r))}z`;
}

function slot(index: number, offset = 0, dur = 220): CSSProperties {
  return { "--at": `${Math.min(index, 7) * 22 + offset}ms`, "--dur": `${dur}ms` } as CSSProperties;
}

const safeValue = (value: number | undefined) => (value !== undefined && Number.isFinite(value) && value > 0 ? value : 0);

/** 작은 배수 막대: 지표마다 같은 꼴, 행마다 0부터 선형 축, 값은 막대 끝에 직접. */
export function InkBarMultiples({ plate: plateProp, metrics, categories, emphasisIndex, emphasisNote, booleans, rowHref }: InkBarMultiplesProps) {
  const { text } = usePrintCopy();
  const routePlate = useRoutePlate();
  const plate = plateProp ?? routePlate;
  const defs = `ib${useId().replace(/:/g, "")}`;
  const { ref, width } = useElementWidth(560);
  const narrow = width < CHART_NARROW_PX;
  const columns = metrics.length > 1 && width >= 560 ? 2 : 1;
  const panelW = (width - PANEL_GAP * (columns - 1)) / columns;
  const rowH = rowHref ? 44 : narrow ? 25 : 27;
  const barH = narrow ? 11 : 13;
  const headH = metrics.length > 1 ? 28 : 0;
  const labelW = Math.min(panelW * 0.36, Math.max(36, ...categories.map((c) => estimateTextWidth(text(c), FONT))) + 12);
  const valueW = Math.max(28, ...metrics.flatMap((m) => m.values.map((v) => estimateTextWidth(m.format(safeValue(v)), FONT)))) + 10;
  const plotW = Math.max(24, panelW - labelW - valueW);
  const markCount = metrics.length * categories.length;
  const focusable = !rowHref && markCount <= MAX_FOCUSABLE_MARKS;
  const emphasis = emphasisIndex !== undefined && emphasisIndex >= 0 && emphasisIndex < categories.length ? emphasisIndex : undefined;

  const panels = metrics.map((metric, metricIndex) => {
    const axis = niceAxis(Math.max(...metric.values.map(safeValue)));
    const ends = categories.map((_, i) => (safeValue(metric.values[i]) / axis.max) * plotW);
    let noteText: string | undefined;
    if (emphasisNote && emphasis !== undefined && metricIndex === 0) {
      const room = panelW - (labelW + ends[emphasis] + 6 + estimateTextWidth(metric.format(safeValue(metric.values[emphasis])), FONT) + 16);
      const full = text(emphasisNote.full);
      noteText = estimateTextWidth(full, 12) + 24 <= room ? full : text(emphasisNote.short);
    }
    return { metric, axis, ends, noteText };
  });
  const panelH = headH + categories.length * rowH;
  const gridRows = Math.ceil(metrics.length / columns);
  const boolLabelW = booleans?.length ? Math.min(width * 0.4, Math.max(...booleans.map((b) => estimateTextWidth(text(b.label), FONT))) + 14) : 0;
  const colW = booleans?.length ? (width - boolLabelW) / categories.length : 0;
  const boolTop = gridRows * panelH + (gridRows - 1) * 18 + (booleans?.length ? 24 : 0);
  const height = boolTop + (booleans?.length ? 30 + booleans.length * 30 : 0) + 4;
  const summary = metrics.map((m) => `${text(m.label)}: ${categories.map((c, i) => `${text(c)} ${m.format(safeValue(m.values[i]))}`).join(", ")}`).concat((booleans ?? []).map((b) => `${text(b.label)}: ${categories.map((c, i) => `${text(c)} ${b.values[i] ? "✓" : "–"}`).join(", ")}`)).join(" / ");

  let barIndex = 0;
  return (
    <div ref={ref} className="ink-bars">
      <svg viewBox={`0 0 ${num(width)} ${num(height)}`} width={width} height={height} role={focusable ? "group" : "img"} aria-label={summary}>
        {focusable ? null : <desc>{summary}</desc>}
        <PrintDefs id={defs} plate={plate} sketch={false} />
        {panels.map(({ metric, ends, noteText }, metricIndex) => {
          const px = (metricIndex % columns) * (panelW + PANEL_GAP);
          const py = Math.floor(metricIndex / columns) * (panelH + 18);
          const x0 = px + labelW;
          return (
            <g key={metric.key}>
              {headH ? <text className="ink-bars__head" x={px} y={py + 15}>{text(metric.label)}</text> : null}
              <path d={`M${num(x0)} ${num(py + headH + 3)}V${num(py + panelH - 3)}`} className="ink-bars__axis" />
              {categories.map((category, i) => {
                const cy = py + headH + i * rowH + rowH / 2;
                const value = safeValue(metric.values[i]);
                const strong = i === emphasis;
                const label = `${text(category)} ${metric.format(value)}`;
                const order = barIndex++;
                const row: ReactNode = (
                  <>
                    <rect className="ink-bars__ring" x={px - 4} y={cy - rowH / 2 + 1} width={labelW + ends[i] + valueW} height={rowH - 2} rx={4} />
                    <text className="ink-bars__cat" data-strong={strong || undefined} x={x0 - 10} y={cy} textAnchor="end">{text(category)}</text>
                    {value > 0 ? (
                      <path
                        className="ink-bars__bar pm-grow-x"
                        data-strong={strong || undefined}
                        d={barPath(x0 + 0.75, cy - barH / 2, Math.max(1.5, ends[i]), barH)}
                        fill={strong ? printTone(defs, "plate", 4) : "currentColor"}
                        style={slot(order)}
                      />
                    ) : null}
                    <text className="ink-bars__val pm-place" x={x0 + ends[i] + 7} y={cy} style={slot(order, 100, 180)}>{metric.format(value)}</text>
                  </>
                );
                if (rowHref) return <a key={i} href={rowHref(i)} className="ink-bars__mark" aria-label={label}>{row}</a>;
                return focusable
                  ? <g key={i} className="ink-bars__mark" tabIndex={0} role="img" aria-label={label}>{row}</g>
                  : <g key={i}>{row}</g>;
              })}
              {noteText && emphasis !== undefined ? (() => {
                const cy = py + headH + emphasis * rowH + rowH / 2;
                const nx = x0 + ends[emphasis] + 7 + estimateTextWidth(metric.format(safeValue(metric.values[emphasis])), FONT) + 12;
                const nw = estimateTextWidth(noteText, 12) + 20;
                return (
                  <g className="ink-bars__note pm-place" aria-hidden="true" style={slot(8, 120, 180)}>
                    <path d={`M${num(nx + 6)} ${num(cy - 11)}h${num(nw - 6)}a11 11 0 0 1 0 22h${num(-(nw - 6))}a11 11 0 0 1 -6 -3.4l-6 -7.6 6 -7.6a11 11 0 0 1 6 -3.4z`} />
                    <text x={nx + 6 + nw / 2 - 3} y={cy} textAnchor="middle">{noteText}</text>
                  </g>
                );
              })() : null}
            </g>
          );
        })}
        {booleans?.length ? (
          <g className="ink-bars__bools">
            {categories.map((category, j) => {
              const cx = boolLabelW + j * colW + colW / 2;
              const w = estimateTextWidth(text(category), 12);
              return (
                <g key={j}>
                  <text className="ink-bars__colhead" data-strong={j === emphasis || undefined} x={cx} y={boolTop + 12} textAnchor="middle">{text(category)}</text>
                  {j === emphasis ? <path className="ink-bars__underline" d={`M${num(cx - w / 2)} ${num(boolTop + 21)}h${num(w)}`} /> : null}
                </g>
              );
            })}
            {booleans.map((row, r) => {
              const cy = boolTop + 30 + r * 30 + 15;
              return (
                <g key={row.label.ko}>
                  <text className="ink-bars__cat" x={0} y={cy}>{text(row.label)}</text>
                  {categories.map((_, j) => {
                    const cx = boolLabelW + j * colW + colW / 2;
                    return row.values[j]
                      ? <path key={j} className="ink-bars__yes" data-mark="yes" d={`M${num(cx - 6)} ${num(cy)}l4.2 4.6 8 -10.2`} />
                      : <g key={j} data-mark="no"><rect className="ink-bars__no" x={cx - 8} y={cy - 8} width={16} height={16} rx={2} /><path className="ink-bars__dash" d={`M${num(cx - 3.5)} ${num(cy)}h7`} /></g>;
                  })}
                </g>
              );
            })}
          </g>
        ) : null}
      </svg>
    </div>
  );
}
