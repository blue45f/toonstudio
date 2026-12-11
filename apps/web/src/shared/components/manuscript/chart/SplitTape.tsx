import type { CSSProperties } from "react";

import { plateStyle } from "../core/print-plates";
import type { PlateId } from "../core/print-types";
import "../core/ms-core.css";
import "./ink-chart.css";

/**
 * 가는 분할 띠(6px 미만) — 카드 가장자리용. 망점이 보이지 않는 굵기라 구간을 먹 · 판 · 판 옅은 면으로 칠하고,
 * 구간 사이는 종이 틈 2px. 이름은 싣지 않는다(장식 띠, 같은 정보가 곁에 글자로 있다).
 */
export function SplitTape({ count, plate, height, active }: {
  readonly count: number;
  readonly plate: PlateId;
  readonly height: number;
  /** 짚은 구간(먹 밑줄 대신 테두리 없이 더 진하게). */
  readonly active?: number;
}) {
  return (
    <span className="ink-tape" style={{ ...plateStyle(plate), height } as CSSProperties} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <i key={i} data-fill={(["ink", "plate", "tint"] as const)[i % 3]} data-active={i === active || undefined} />
      ))}
    </span>
  );
}
