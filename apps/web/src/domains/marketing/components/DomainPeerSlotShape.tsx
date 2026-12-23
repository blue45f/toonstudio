import type { ReactElement } from "react";

export interface DomainPeerSlotShapeProps {
  readonly slot: number;
  readonly cx: number;
  readonly cy: number;
  readonly fill: string;
  readonly size?: number;
}

/** 색을 못 가려도 구분되도록 자리마다 다른 모양을 쓴다. */
export function DomainPeerSlotShape({ slot, cx, cy, fill, size = 4.5 }: DomainPeerSlotShapeProps): ReactElement {
  const shared = { fill, stroke: "var(--dpb-canvas)", strokeWidth: 1.4 };
  switch (slot % 4) {
    case 0:
      return <circle cx={cx} cy={cy} r={size} {...shared} />;
    case 1:
      return <rect x={cx - size} y={cy - size} width={size * 2} height={size * 2} rx={1.2} {...shared} />;
    case 2:
      return <polygon points={`${cx},${cy - size - 1} ${cx + size + 1},${cy} ${cx},${cy + size + 1} ${cx - size - 1},${cy}`} {...shared} />;
    default:
      return <polygon points={`${cx},${cy - size - 1} ${cx + size + 1},${cy + size} ${cx - size - 1},${cy + size}`} {...shared} />;
  }
}
