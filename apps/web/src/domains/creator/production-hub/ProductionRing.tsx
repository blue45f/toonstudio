import type { CSSProperties, ReactNode } from "react";

import "./production-frame.css";

/** 진행만큼 테두리가 채워진 동그라미. 안에는 회차 번호처럼 짧은 것 하나만 넣는다. */
export function ProductionRing({ percent, now = false, blocked = false, children }: {
  readonly percent: number;
  readonly now?: boolean;
  readonly blocked?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <span className="production-road__stop" data-now={now} data-blocked={blocked} style={{ "--road-fill": `${percent}%` } as CSSProperties}>
      <span>{children}</span>
    </span>
  );
}
