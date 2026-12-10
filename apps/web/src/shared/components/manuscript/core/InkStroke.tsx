import type { CSSProperties } from "react";

import type { InkWeight } from "./print-tone";
import { INK_WEIGHTS, printSketchPaint } from "./print-tone";

export interface InkStrokeProps {
  readonly d: string;
  readonly weight: InkWeight;
  /** sketch = 청색 연필 밑그림(먹이 지나간 뒤 지워짐) · ink = 먹 선. */
  readonly layer: "sketch" | "ink";
  /** 시작(ms)·길이(ms). 무대가 재생할 때만 쓰인다. */
  readonly at?: number;
  readonly dur?: number;
  /** 밑그림 칠감을 찾을 PrintDefs id. 밑그림 층이면 필요하다. */
  readonly defsId?: string;
  /** 밑그림이 끝 그림에 남는가(기본 false = 먹이 지나가면 지워짐). */
  readonly keepSketch?: boolean;
  /** 지워지는 시점(ms, 밑그림만). */
  readonly eraseAt?: number;
}

/**
 * 그어지는 획. pathLength=1 이라 획 길이와 상관없이 같은 문법으로 그어진다.
 * 끝 그림(기본 스타일)에서는 다 그어진 선이다 — 움직임은 무대가 playing 일 때만.
 */
export function InkStroke({ d, weight, layer, at, dur, defsId, keepSketch = false, eraseAt }: InkStrokeProps) {
  const sketch = layer === "sketch";
  const style = {
    ...(at === undefined ? {} : { "--at": `${at}ms` }),
    ...(dur === undefined ? {} : { "--dur": `${dur}ms` }),
    ...(eraseAt === undefined ? {} : { "--erase-at": `${eraseAt}ms` }),
  } as CSSProperties;
  return (
    <path
      className={sketch ? "pm-pencil" : "pm-draw"}
      data-erase={sketch ? String(!keepSketch) : undefined}
      d={d}
      pathLength={1}
      fill="none"
      stroke={sketch && defsId ? printSketchPaint(defsId) : "var(--print-ink)"}
      strokeOpacity={sketch && !defsId ? 0.35 : undefined}
      strokeWidth={INK_WEIGHTS[weight]}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
    />
  );
}
