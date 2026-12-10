import type { CSSProperties, ReactNode } from "react";
import { useId } from "react";

import { num } from "./print-geometry";
import { usePrintStage } from "./print-stage-context";
import type { PrintPoint } from "./print-types";

export interface PlateRegisterProps {
  /** 쉼 자리: 맞은 판 · 일부러 조금 어긋난 판(손으로 찍은 맛). */
  readonly rest: "registered" | "misregistered";
  /** 판이 한 점에서 번져 퍼진다(원점·끝 반지름, 그림 좌표). */
  readonly bleed?: { readonly origin: PrintPoint; readonly r: number };
  readonly at?: number;
  readonly dur?: number;
  readonly children: ReactNode;
}

/**
 * 판 그룹. 쪽의 주인공 그림(무대가 판 맞춤 자리를 얻었을 때)만 판이 핀에 맞아 들어간다 —
 * 그 밖에는 처음부터 맞은 판이고, 번짐(bleed)이 있으면 번짐만 한다.
 */
export function PlateRegister({ rest, bleed, at, dur, children }: PlateRegisterProps) {
  const { heroToken } = usePrintStage();
  const clipId = `${useId().replace(/:/g, "")}-bleed`;
  const timing = {
    ...(at === undefined ? {} : { "--at": `${at}ms` }),
    ...(dur === undefined ? {} : { "--dur": `${dur}ms` }),
  } as CSSProperties;
  return (
    <g
      className={heroToken ? "pm-plate" : undefined}
      transform={rest === "misregistered" ? "translate(1.6 -1.2)" : undefined}
      style={timing}
    >
      {bleed ? (
        <>
          <clipPath id={clipId}>
            <circle
              className="pm-bleed"
              cx={num(bleed.origin[0])}
              cy={num(bleed.origin[1])}
              r={num(bleed.r)}
              style={{ ...timing, "--r-end": `${num(bleed.r)}px` } as CSSProperties}
            />
          </clipPath>
          <g clipPath={`url(#${clipId})`}>{children}</g>
        </>
      ) : children}
    </g>
  );
}
