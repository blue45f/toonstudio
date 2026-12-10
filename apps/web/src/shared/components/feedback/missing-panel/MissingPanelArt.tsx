import type { CSSProperties } from "react";
import { useId } from "react";

import { InkStroke } from "@/shared/components/manuscript/core/InkStroke";
import { PlateRegister } from "@/shared/components/manuscript/core/PlateRegister";
import { PrintDefs } from "@/shared/components/manuscript/core/PrintDefs";
import { PrintSheet } from "@/shared/components/manuscript/core/PrintSheet";
import { PrintStage } from "@/shared/components/manuscript/core/PrintStage";
import { printGrain, printSketchHatch, printTone } from "@/shared/components/manuscript/core/print-tone";
import { useRoutePlate } from "@/shared/components/manuscript/core/route-plate";
import { SfxGlyph } from "@/shared/components/manuscript/core/SfxGlyph";
import { SpeechBalloon } from "@/shared/components/manuscript/core/SpeechBalloon";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";

import {
  FALL_LINES, GAP_SKETCH, GAP_TICKS, LEFT_BRUSH, LEFT_INK_DOTS, LEFT_PLATE_DOTS, MISSING_VIEWBOX, PANEL_GAP, PANEL_PATHS,
  PIECE, PIECE_BRUSH, PIECE_PATH, PIECE_PLATE_DOTS, RIGHT_INK_DOTS,
} from "./missing-panel-geometry";
import "./missing-panel.css";

const BORDER = 3.2;
/** 떨어지기 전 자리(조각 좌표): 빠진 자리 안, 똑바로. */
const FALL_FROM = { "--fall-from-x": "38px", "--fall-from-y": "-128px", "--fall-from-r": "15deg" } as CSSProperties;

/**
 * 404 그림 — 세 컷 중 가운데 컷이 빠져 왼쪽 아래로 떨어져 있다. 판은 경로 판(404 는 주홍)이고,
 * 판 면은 주 단추에서 먼 쪽에만 있다(PLATE_ZONE). 말풍선은 단추 쪽 컷에 있어 판 그림자를 쓰지 않는다.
 * 세션에 한 번, 700ms 안에 그어지고(칸 테두리) → 판이 맞고 → 조각이 떨어지고 → 말풍선 → 효과음.
 */
export function MissingPanelArt() {
  const plate = useRoutePlate();
  const { text } = usePrintCopy();
  const defs = `mp${useId().replace(/:/g, "")}`;
  const [width, height] = MISSING_VIEWBOX;
  return (
    <PrintStage as="figure" reveal="session" sessionKey="not-found" plate={plate} budget="hero" hideReplay className="mp-art">
      <PrintSheet variant="sheet" plate={plate} tilt={-1.2} marks="crop+register" as="div" style={{ "--ms-sheet-pad": "0" } as CSSProperties}>
        <div className="ms-art mp-art__frame">
          <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            <PrintDefs id={defs} plate={plate} />
            <rect width={width} height={height} fill={printGrain(defs)} />

            <clipPath id={`${defs}-left`}><path d={PANEL_PATHS.left} /></clipPath>
            <clipPath id={`${defs}-right`}><path d={PANEL_PATHS.right} /></clipPath>
            <clipPath id={`${defs}-piece`}><path d={PIECE_PATH} /></clipPath>
            <g clipPath={`url(#${defs}-left)`}>
              <path d={LEFT_INK_DOTS} fill="var(--print-ink)" />
              <PlateRegister rest="misregistered" at={160} dur={260}>
                <path d={LEFT_PLATE_DOTS} fill="var(--print-plate)" />
              </PlateRegister>
            </g>
            <path d={RIGHT_INK_DOTS} fill="var(--print-ink)" clipPath={`url(#${defs}-right)`} />
            <path d={LEFT_BRUSH} fill="var(--print-ink)" className="pm-place" style={{ "--at": "120ms", "--dur": "200ms" } as CSSProperties} />

            <rect x={PANEL_GAP.x} y={PANEL_GAP.y} width={PANEL_GAP.w} height={PANEL_GAP.h} fill={printSketchHatch(defs)} opacity={0.55} />
            {GAP_SKETCH.map((d) => <InkStroke key={d} d={d} weight="line" layer="sketch" defsId={defs} keepSketch at={40} dur={220} />)}
            <path d={PANEL_PATHS.gap} fill="none" stroke="var(--print-ink)" strokeWidth={1.5} strokeDasharray="7 6" />
            <path d={GAP_TICKS} fill="none" stroke="var(--print-ink)" strokeWidth={1.4} strokeLinecap="round" />

            <InkStroke d={PANEL_PATHS.left} weight="bold" layer="ink" at={0} dur={260} />
            <InkStroke d={PANEL_PATHS.right} weight="bold" layer="ink" at={60} dur={260} />

            {FALL_LINES.map((d, i) => <InkStroke key={d} d={d} weight="line" layer="ink" at={420 + i * 30} dur={120} />)}

            <g transform={`translate(${PIECE.cx} ${PIECE.cy}) rotate(${PIECE.rotate})`}>
              <g className="pm-fall" style={{ ...FALL_FROM, "--at": "260ms", "--dur": "260ms" } as CSSProperties}>
                <path d={PIECE_PATH} fill="var(--print-paper)" />
                <path d={PIECE_PATH} fill={printTone(defs, "ink", 1)} />
                <path d={PIECE_PLATE_DOTS} fill="var(--print-plate)" clipPath={`url(#${defs}-piece)`} />
                <path d={PIECE_BRUSH} fill="var(--print-ink)" />
                <path d={PIECE_PATH} fill="none" stroke="var(--print-ink)" strokeWidth={BORDER} strokeLinejoin="round" />
              </g>
            </g>
          </svg>
          <span className="mp-art__sfx">
            <SfxGlyph glyph="404" plate={plate} size="21cqw" tilt={-6} slot={{ at: 520, dur: 180 }} />
          </span>
          <span className="mp-art__balloon">
            <SpeechBalloon kind="say" tail={{ to: [-14, 118] }} slot={{ at: 440, dur: 200 }} shade={false}>
              {text({ ko: "여기 있던 컷이 없어요", en: "A panel is missing here" })}
            </SpeechBalloon>
          </span>
        </div>
      </PrintSheet>
    </PrintStage>
  );
}
