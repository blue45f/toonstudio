import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import type { BalloonKind } from "./balloon-shapes";
import { balloonShape } from "./balloon-shapes";
import { num } from "./print-geometry";
import type { PrintSlot } from "./print-motion-schedule";
import { printSlotStyle } from "./print-motion-schedule";
import type { PrintPoint } from "./print-types";
import "./ms-core.css";

export interface SpeechBalloonProps {
  readonly kind: BalloonKind;
  /** 꼬리 끝(말풍선 상자 0~100 좌표, 상자 밖이면 말하는 쪽). 나레이션은 무시. */
  readonly tail?: { readonly to: PrintPoint };
  /** 무대 안에서 튀어나오는 박자(기본 pop). */
  readonly beat?: "pop" | "none";
  /** 박자 시간표 한 칸(schedulePrint 결과). */
  readonly slot?: PrintSlot;
  /** 판 색 그림자 면(기본 true). 판은 무대·시트의 --print-plate 를 따른다. */
  readonly shade?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly children: ReactNode;
}

/**
 * 말풍선 다섯 꼴 — 말·외침·생각·나레이션·속삭임. 윤곽은 SVG(먹 선, 종이 채움), 안의 글은 HTML 이라
 * 언어가 바뀌어도 다시 그릴 필요가 없다. 판 색은 뒤로 비켜 찍힌 그림자 면에만 쓴다.
 */
export function SpeechBalloon({ kind, tail, beat = "pop", slot, shade = true, className, style, children }: SpeechBalloonProps) {
  const shape = balloonShape(kind, kind === "narration" ? undefined : tail?.to);
  const dashed = kind === "whisper" ? "5 4" : undefined;
  const outline = (
    <>
      <path d={shape.outline} vectorEffect="non-scaling-stroke" />
      {shape.bubbles.map((bubble) => (
        <ellipse key={`${num(bubble.cx)}-${num(bubble.cy)}`} cx={num(bubble.cx)} cy={num(bubble.cy)} rx={bubble.r} ry={bubble.r} vectorEffect="non-scaling-stroke" />
      ))}
    </>
  );
  return (
    <span
      className={cn("ms-balloon", beat === "pop" && "pm-pop", className)}
      data-kind={kind}
      style={{ ...printSlotStyle(slot), ...style } as CSSProperties}
    >
      {shade ? (
        <svg className="ms-balloon__shape ms-balloon__shape--shade" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" fill="var(--print-plate)">
          {outline}
        </svg>
      ) : null}
      <svg
        className="ms-balloon__shape"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        fill="var(--print-paper)"
        stroke="var(--print-ink)"
        strokeWidth={kind === "shout" ? 2.4 : 1.8}
        strokeLinejoin="round"
        strokeDasharray={dashed}
      >
        {outline}
      </svg>
      <span className="ms-balloon__text">{children}</span>
    </span>
  );
}
