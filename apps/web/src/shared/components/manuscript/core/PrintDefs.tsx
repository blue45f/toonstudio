import { useState } from "react";
import type { CSSProperties } from "react";

import { num } from "./print-geometry";
import { plateVar } from "./print-plates";
import { coverageRadius, PRINT_COVERAGE_STEPS } from "./print-tone";
import type { PlateId } from "./print-types";

export interface PrintDefsProps {
  /** 그림마다 고유한 접두(useId 로 만든다). 무늬 id 는 `${id}-p1` … */
  readonly id: string;
  readonly plate: PlateId;
  /** 먹 망점 다섯 단을 넣는다(기본 true). */
  readonly ink?: boolean;
  /** 밑그림 빗금·연필 칠감을 넣는다(기본 true). */
  readonly sketch?: boolean;
  /** 망점 칸(그림 좌표). 생략하면 화면 1배율 6, 그 밖 5 — 1배율 격자무늬를 피한다. */
  readonly cell?: number;
}

function defaultCell(): number {
  return typeof window !== "undefined" && window.devicePixelRatio < 2 ? 6 : 5;
}

/** 대체(강제 색·인쇄 대비) 빗금: 판 70% 이상 = 45°·간격 4, 그 밖 = −45°·간격 7, 먹 = 채움. */
function HatchPattern({ id, angle, gap }: { readonly id: string; readonly angle: number; readonly gap: number }) {
  return (
    <pattern id={id} width={gap} height={gap} patternUnits="userSpaceOnUse" patternTransform={`rotate(${angle})`}>
      <path d={`M0 0v${gap}`} className="ms-hatch-line" fill="none" stroke="var(--print-ink)" strokeWidth={1.2} />
    </pattern>
  );
}

/**
 * 그림 한 장의 무늬 정의 — 판 망점 다섯 단(15°)·먹 망점 다섯 단(45°)·대체 빗금 두 종·밑그림 빗금·종이 결·화살촉.
 * 판과 먹의 각을 갈라 무아레를 피한다. 강제 색 모드에서는 망점 대신 빗금이 보인다(ms-core.css).
 */
export function PrintDefs({ id, plate, ink = true, sketch = true, cell }: PrintDefsProps) {
  const [autoCell] = useState(defaultCell);
  const c = cell ?? autoCell;
  const half = c / 2;
  return (
    <defs style={{ "--print-plate": plateVar(plate) } as CSSProperties}>
      <HatchPattern id={`${id}-h70`} angle={45} gap={4} />
      <HatchPattern id={`${id}-h30`} angle={-45} gap={7} />
      {PRINT_COVERAGE_STEPS.map((percent, index) => (
        <pattern key={`p${percent}`} id={`${id}-p${index + 1}`} width={c} height={c} patternUnits="userSpaceOnUse" patternTransform="rotate(15)">
          <circle className="ms-dot" cx={half} cy={half} r={num(coverageRadius(c, percent))} fill="var(--print-plate)" />
          <rect className="ms-hatch" width={c} height={c} fill={`url(#${id}-${percent >= 50 ? "h70" : "h30"})`} />
        </pattern>
      ))}
      {ink ? PRINT_COVERAGE_STEPS.map((percent, index) => (
        <pattern key={`k${percent}`} id={`${id}-k${index + 1}`} width={c + 1} height={c + 1} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <circle className="ms-dot" cx={(c + 1) / 2} cy={(c + 1) / 2} r={num(coverageRadius(c + 1, percent))} fill="var(--print-ink)" />
          <rect className="ms-hatch ms-hatch--ink" width={c + 1} height={c + 1} fill="var(--print-ink)" fillOpacity={percent / 100} />
        </pattern>
      )) : null}
      {sketch ? (
        <>
          <pattern id={`${id}-sk`} width={8} height={8} patternUnits="userSpaceOnUse">
            <rect width={8} height={8} fill="var(--print-sketch)" />
          </pattern>
          <pattern id={`${id}-hs`} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
            <rect width={1.1} height={7} fill="var(--print-sketch)" />
          </pattern>
        </>
      ) : null}
      <pattern id={`${id}-gr`} width={67} height={59} patternUnits="userSpaceOnUse">
        <path
          d="M7 9h1.2M31 4h.8M52 13h1.4M14 27h.9M44 31h1.1M61 40h.7M23 47h1.3M5 53h.8M38 55h1M58 22h.9M19 16h.6M47 47h1.2"
          fill="none" stroke="var(--print-ink)" strokeOpacity={0.11} strokeWidth={1.3} strokeLinecap="round"
        />
      </pattern>
      <marker id={`${id}-arrow`} viewBox="0 0 10 10" refX={8} refY={5} markerWidth={6} markerHeight={6} orient="auto-start-reverse">
        <path d="M0 0L10 5L0 10Z" fill="var(--print-ink)" />
      </marker>
    </defs>
  );
}
