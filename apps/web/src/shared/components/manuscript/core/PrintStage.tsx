import { RotateCcw } from "lucide-react";
import { useCallback, useMemo, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import { plateStyle } from "./print-plates";
import { PrintStageContext } from "./print-stage-context";
import type { Bi, PlateId, PrintBudget, PrintRevealTrigger } from "./print-types";
import { usePrintCopy } from "./use-print-copy";
import { usePrintReveal } from "./use-print-reveal";
import "./ms-core.css";
import "./print-motion.css";

export interface PrintStageProps {
  readonly as?: "div" | "figure" | "section";
  readonly reveal: PrintRevealTrigger;
  readonly sessionKey?: string;
  readonly plate: PlateId;
  /** 기본 "auto". "hero" 는 쪽의 주인공 그림 하나에만. */
  readonly budget?: PrintBudget;
  /** 다시 그리기 단추 이름. 기본 "다시 그리기 / Draw again". */
  readonly replayLabel?: Bi;
  /** 다시 그리기 단추를 숨긴다(작은 칸·목록처럼 다시 볼 일이 없는 곳). */
  readonly hideReplay?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly "aria-label"?: string;
  readonly "aria-labelledby"?: string;
  readonly children: ReactNode;
}

const DEFAULT_REPLAY: Bi = { ko: "다시 그리기", en: "Draw again" };

/**
 * 움직이는 원고 그림의 무대 — 상태 속성(data-pm-state)·판 변수·다시 그리기 단추.
 * 안쪽 부품(InkStroke·PlateRegister·SpeechBalloon·SfxGlyph·PrintStamp)은 이 상태를 따라 한 번 그려진다.
 */
export function PrintStage({
  as: Tag = "div", reveal, sessionKey, plate, budget = "auto", replayLabel = DEFAULT_REPLAY, hideReplay = false,
  className, style, children, ...aria
}: PrintStageProps) {
  const { text } = usePrintCopy();
  const motion = usePrintReveal({ trigger: reveal, sessionKey, budget });
  const { heroToken, state, replay } = motion;
  const onReplay = useCallback((event: MouseEvent<HTMLButtonElement>) => replay({ instant: event.detail === 0 }), [replay]);
  const stageContextValue = useMemo(() => ({ heroToken, state }), [heroToken, state]);
  const stageStyle = useMemo(() => ({ ...plateStyle(plate), ...style } as CSSProperties), [plate, style]);
  return (
    <Tag
      ref={motion.ref}
      className={cn("pm-host ms-stage", className)}
      data-pm-state={state}
      data-pm-hero={heroToken ? "true" : undefined}
      style={stageStyle}
      {...aria}
    >
      <PrintStageContext.Provider value={stageContextValue}>
        {children}
      </PrintStageContext.Provider>
      {!hideReplay && motion.canReplay ? (
        <button type="button" className="ms-stage__replay" data-pm-replay="" onClick={onReplay} aria-label={text(replayLabel)} title={text(replayLabel)}>
          <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
    </Tag>
  );
}
