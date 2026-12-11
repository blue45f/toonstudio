/** 단계 글리프의 공용 도형(종이 한 장, 글줄). 색·굵기는 stage-glyph-paint 에서. */
import type { ReactNode } from "react";

import { GW, PAPER, line } from "./stage-glyph-paint";

/** 종이 한 장: 종이 면 + 굵은 먹 윤곽, fold 가 있으면 오른쪽 위 귀퉁이를 접는다. */
export function Sheet({ x, y, w, h, fold = 0, fill = PAPER, weight = GW.bold }: {
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly fold?: number; readonly fill?: string; readonly weight?: number;
}) {
  const d = fold > 0
    ? `M${x} ${y}h${w - fold}l${fold} ${fold}v${h - fold}h${-w}Z`
    : `M${x} ${y}h${w}v${h}h${-w}Z`;
  return (
    <>
      <path d={d} fill={fill} />
      <path d={d} {...line(weight)} />
      {fold > 0 ? <path d={`M${x + w - fold} ${y}v${fold}h${fold}`} {...line(GW.hair)} /> : null}
    </>
  );
}

/** 가는 글줄 n 개(대본·서류의 글자 자리). */
export function TextLines({ x, y, w, n, gap = 8, ragged = true }: {
  readonly x: number; readonly y: number; readonly w: number; readonly n: number; readonly gap?: number; readonly ragged?: boolean;
}): ReactNode {
  return Array.from({ length: n }, (_, index) => (
    <path key={index} d={`M${x} ${y + index * gap}h${ragged && index % 2 === 1 ? Math.round(w * 0.72) : w}`} {...line(GW.hair)} />
  ));
}
