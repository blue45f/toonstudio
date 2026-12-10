import { useId } from "react";
import type { CSSProperties } from "react";

import { PrintDefs } from "../core/PrintDefs";
import { PrintStamp } from "../core/PrintStamp";
import { num } from "../core/print-geometry";
import { printTone } from "../core/print-tone";
import type { Bi, PlateId, StampKind } from "../core/print-types";
import { useRoutePlate } from "../core/route-plate";
import { usePrintCopy } from "../core/use-print-copy";
import { CHART_NARROW_PX, estimateTextWidth, layoutBarLabels } from "./chart-layout";
import { useElementWidth } from "./use-element-width";
import "../core/ms-core.css";
import "./ink-chart.css";

export interface SplitRow {
  readonly label: Bi;
  readonly unit: Bi;
  readonly parts: readonly { readonly label: Bi; readonly value: number }[];
  /** 이 구간 끝에 도장(기본 "추정"). */
  readonly stampOn?: number;
  readonly stamp?: StampKind;
}

export interface SpectrumSplitBarProps {
  readonly rows: readonly SplitRow[];
  readonly hero?: { readonly value: number; readonly label: Bi };
  /** 판(생략하면 지금 화면의 판). */
  readonly plate?: PlateId;
  /** 띠만: 행 이름은 화면에서 감추고(접근 이름에는 남김), 칸에는 구간 이름만(값 없음). 장르 띠처럼 몫이 없는 구성에 쓴다. */
  readonly bare?: boolean;
}

const FONT = 13;
const BAR_H = 28;
const BARE_H = 24;
const GAP = 2;
const OUT_ROW = 20;

type Fill = "ink" | 1 | 2 | 3 | 4 | 5;
/** 구간 칠 차례: 먹 / 판 70% / 판 30% / 먹 30% / 판 10%. 강제 색에서는 채움 · 45° 빗금 · −45° 빗금 · 회색 · −45° 빗금. */
const FILLS: readonly { readonly ink: boolean; readonly step: Fill }[] = [
  { ink: true, step: "ink" }, { ink: false, step: 4 }, { ink: false, step: 2 }, { ink: true, step: 2 }, { ink: false, step: 1 },
];

const safe = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

/** 한 전체를 구간으로 — 구간 경계는 종이 틈 2px + 먹 가는 선, 값은 칸 안에, 안 맞으면 칸 밖 이름표를 줄 바꿔 쌓는다. */
export function SpectrumSplitBar({ rows, hero, plate: plateProp, bare = false }: SpectrumSplitBarProps) {
  const { text, korean } = usePrintCopy();
  const routePlate = useRoutePlate();
  const plate = plateProp ?? routePlate;
  const defs = `sb${useId().replace(/:/g, "")}`;
  const { ref, width } = useElementWidth(560);
  const narrow = width < CHART_NARROW_PX;
  const fmt = new Intl.NumberFormat(korean ? "ko-KR" : "en-US");
  const barH = bare ? BARE_H : BAR_H;
  const labelW = bare || narrow ? 0 : Math.min(width * 0.3, Math.max(...rows.map((r) => estimateTextWidth(text(r.label), FONT))) + 18);
  const barW = Math.max(40, width - labelW);

  let y = 0;
  let order = 0;
  const stamps: { key: string; left: number; top: number; kind: StampKind }[] = [];
  const drawn = rows.map((row, rowIndex) => {
    const titleY = !bare && narrow ? y + 13 : undefined;
    if (titleY !== undefined) y += 22;
    const top = y;
    const total = row.parts.reduce((sum, part) => sum + safe(part.value), 0) || 1;
    let cursor = 0;
    const segs = row.parts.map((part, i) => {
      const share = safe(part.value) / total;
      const x = labelW + cursor * barW;
      cursor += share;
      const w = Math.max(0, share * barW - (i < row.parts.length - 1 ? GAP : 0));
      const name = text(part.label);
      const value = fmt.format(safe(part.value));
      const both = bare ? name : `${name} ${value}`;
      const fits = (s: string) => estimateTextWidth(s, FONT) + 16 <= w;
      const inside = fits(both) ? both : !bare && fits(value) ? value : undefined;
      const outside = inside === both ? undefined : bare ? name : inside === value ? name : both;
      return { x, w, fill: FILLS[i % FILLS.length], inside, outside, order: order++ };
    });
    const outs = segs.map((seg, i) => ({ seg, i })).filter(({ seg }) => seg.outside);
    const placed = layoutBarLabels(outs.map(({ seg }) => ({ start: seg.x - labelW, width: estimateTextWidth(seg.outside ?? "", 12) + 16 })), barW, 10);
    const outRows = placed.reduce((max, p) => Math.max(max, p.row + 1), 0);
    if (row.stampOn !== undefined && segs[row.stampOn] && !bare) {
      const seg = segs[row.stampOn];
      stamps.push({ key: `${rowIndex}`, left: Math.min(seg.x + seg.w - 30, width - 60), top: top - 12, kind: row.stamp ?? "estimate" });
    }
    y += barH + outRows * OUT_ROW + (rowIndex < rows.length - 1 ? 18 : 2);
    return { row, top, titleY, segs, outs, placed };
  });
  const summary = rows.map((row) => `${text(row.label)}: ${row.parts.map((p) => (bare ? text(p.label) : `${text(p.label)} ${fmt.format(safe(p.value))}${text(row.unit)}`)).join(", ")}`).join(" / ");

  return (
    <div ref={ref} className="ink-split" data-bare={bare || undefined}>
      {hero ? (
        <p className="ink-split__hero">
          <span className="ink-split__hero-num">{fmt.format(safe(hero.value))}</span>
          <span className="ink-split__hero-label">{text(hero.label)}</span>
        </p>
      ) : null}
      <div className="ink-split__art">
        <svg viewBox={`0 0 ${num(width)} ${num(y)}`} width={width} height={y} role="img" aria-label={summary}>
          <desc>{summary}</desc>
          <PrintDefs id={defs} plate={plate} sketch={false} />
          {drawn.map(({ row, top, titleY, segs, outs, placed }) => (
            <g key={row.label.ko}>
              {bare ? null : (
                <text className="ink-split__row" x={0} y={titleY ?? top + barH / 2}>{text(row.label)}</text>
              )}
              {segs.map((seg, i) => (seg.w > 0 ? (
                <g key={i} className="ink-split__seg pm-grow-x" data-fill={seg.fill.ink ? "ink" : "plate"} style={{ "--at": `${Math.min(seg.order, 7) * 22}ms`, "--dur": "220ms" } as CSSProperties}>
                  <rect
                    x={seg.x + (seg.fill.step === "ink" ? 0 : 0.5)} y={top + (seg.fill.step === "ink" ? 0 : 0.5)}
                    width={Math.max(0.5, seg.w - (seg.fill.step === "ink" ? 0 : 1))} height={barH - (seg.fill.step === "ink" ? 0 : 1)}
                    fill={seg.fill.step === "ink" ? "currentColor" : printTone(defs, seg.fill.ink ? "ink" : "plate", seg.fill.step)}
                    className="ink-split__face"
                  />
                  {seg.inside ? (
                    <text className="ink-split__in" data-on={seg.fill.step === "ink" ? "ink" : "dots"} x={seg.x + 8} y={top + barH / 2}>{seg.inside}</text>
                  ) : null}
                </g>
              ) : null))}
              {outs.map(({ seg, i }, k) => {
                const p = placed[k];
                const ly = top + barH + 13 + p.row * OUT_ROW;
                const lx = labelW + p.x;
                return (
                  <g key={`o${i}`} className="ink-split__out">
                    <rect x={lx} y={ly - 5} width={9} height={9} fill={seg.fill.step === "ink" ? "currentColor" : printTone(defs, seg.fill.ink ? "ink" : "plate", seg.fill.step)} className="ink-split__swatch" />
                    <text x={lx + 14} y={ly}>{seg.outside}</text>
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        {stamps.map((stamp) => (
          <span key={stamp.key} className="ink-split__stamp" style={{ left: stamp.left, top: stamp.top }}>
            <PrintStamp kind={stamp.kind} size="sm" rotate={-7} beat="stamp" slot={{ at: 240, dur: 160 }} />
          </span>
        ))}
      </div>
    </div>
  );
}
