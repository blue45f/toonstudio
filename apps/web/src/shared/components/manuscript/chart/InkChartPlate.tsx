import { useId, useState } from "react";
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import { PrintSheet } from "../core/PrintSheet";
import { PrintStamp } from "../core/PrintStamp";
import type { Bi, PlateId, StampKind } from "../core/print-types";
import { usePrintCopy } from "../core/use-print-copy";
import { usePrintReveal } from "../core/use-print-reveal";
import "../core/print-motion.css";
import "./ink-chart.css";

export interface InkChartTable {
  readonly head: readonly Bi[];
  /** 그림과 같은 값(같은 format 으로 만든 글자). 첫 칸은 줄 머리(th). */
  readonly rows: readonly (readonly string[])[];
}

export interface InkChartPlateProps {
  readonly plate: PlateId;
  /** 주장 한 줄(ko ≤26자). 넘길 때만 그린다. */
  readonly title?: Bi;
  /** 출처·기준일 한 줄. 넘길 때만 그린다. */
  readonly slug?: Bi;
  /** 정직 도장(추정·견본·예시 …). 판 오른쪽 위. */
  readonly stamp?: StampKind;
  readonly table: InkChartTable;
  readonly className?: string;
  readonly children: ReactNode;
}

const SHOW_TABLE: Bi = { ko: "표로 보기", en: "View as table" };

/**
 * 도표 판 — 종이 판(재단선) 위에 주장 제목·슬러그·도장·그림, 아래에 같은 값의 진짜 표(접힘).
 * 화면에 들어오면 한 번 그려진다(쪽 예산 auto). 모션 감소·직접 고른 차분히·데이터 절약이면 끝 그림.
 */
export function InkChartPlate({ plate, title, slug, stamp, table, className, children }: InkChartPlateProps) {
  const { text } = usePrintCopy();
  const motion = usePrintReveal({ trigger: "view", budget: "auto" });
  const tableId = useId();
  const [tableOpen, setTableOpen] = useState(false);
  return (
    <div ref={motion.ref} className={cn("pm-host ink-chart", className)} data-pm-state={motion.state}>
      <PrintSheet variant="plate" plate={plate} as="figure" aria-label={title ? text(title) : undefined}>
        {stamp ? (
          <span className="ink-chart__stamp">
            <PrintStamp kind={stamp} size="sm" rotate={-6} beat="stamp" slot={{ at: 260, dur: 160 }} />
          </span>
        ) : null}
        {slug ? <p className="ink-chart__slug">{text(slug)}</p> : null}
        {title ? <p className="ink-chart__title">{text(title)}</p> : null}
        <div className="ink-chart__body">{children}</div>
        {/* 접기 단추 + hidden 표: 소비 화면의 <details> 안에 놓여도 details 가 중첩되지 않는다. */}
        <div className="ink-chart__table">
          <button
            type="button"
            className="ink-chart__table-toggle"
            aria-expanded={tableOpen}
            aria-controls={tableId}
            onClick={() => setTableOpen((open) => !open)}
          >
            <svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true">
              <path d="M1 1h14v10H1zM1 4.5h14M6 4.5V11" fill="none" stroke="currentColor" strokeWidth="1.2" />
            </svg>
            {text(SHOW_TABLE)}
          </button>
          <table id={tableId} hidden={!tableOpen}>
            <thead>
              <tr>{table.head.map((cell) => <th key={cell.ko} scope="col">{text(cell)}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((row, rowIndex) => (
                <tr key={`${row[0] ?? ""}-${rowIndex}`}>
                  {row.map((cell, cellIndex) => (cellIndex === 0
                    ? <th key="head" scope="row">{cell}</th>
                    : <td key={cellIndex}>{cell}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PrintSheet>
    </div>
  );
}
