import { useId } from "react";

import { PrintDefs } from "@/shared/components/manuscript/core/PrintDefs";
import { num } from "@/shared/components/manuscript/core/print-geometry";
import { plateVar } from "@/shared/components/manuscript/core/print-plates";
import { printGrain, printTone } from "@/shared/components/manuscript/core/print-tone";
import type { PlateId } from "@/shared/components/manuscript/core/print-types";

import type { ProofTone } from "../ProofSheet";

import type { EditorProofSpot } from "./editor-geometry";
import {
  FRAME, SIDE, RAIL_X, SIDE_X, TOP_Y, BOTTOM_Y, CANVAS, PAGE, P1, P2, P3, DOOR, NOTES, NOTE_W, BRUSH, BRUSH_DOTS, PERSPECTIVE, CUBE_FRONT, CUBE_SIDE, CUBE_TOP, BALLOON_PATH, BALLOON_TAIL, REVIEW_RING, DOOR_PATH, TOOLS, LAYERS,
} from "./editor-geometry";

export interface EditorProofBaseProps {
  /** 기본 판(자리마다 tones 가 없으면 이 판). */
  readonly plate: PlateId;
  /** 자리마다 면 색 — 핀이 가리키는 목적지의 판과 같게 준다. "ink" = 먹 망점. */
  readonly tones?: Partial<Record<EditorProofSpot, ProofTone>>;
}

function faceFill(tone: ProofTone, defs: string): string {
  return tone === "ink" ? printTone(defs, "ink", 3) : plateVar(tone);
}

/**
 * 교정지 바탕 — 작업실 화면 한 장(도구 줄·원고 세 컷·레이어·제안 쪽지·가상 공간 문).
 * 선·윤곽은 모두 먹이고, 다섯 자리의 면만 그 자리를 가리키는 판으로 칠한다. 글은 굽지 않는다(이름표는 교정지가 단다).
 */
export function EditorProofBase({ plate, tones = {} }: EditorProofBaseProps) {
  const defs = `pe${useId().replace(/:/g, "")}`;
  const perspectiveClip = `${defs}-perspective-clip`;
  const tone = (spot: EditorProofSpot): ProofTone => tones[spot] ?? plate;
  const dotsFill = (spot: EditorProofSpot) => (tone(spot) === "ink" ? "var(--print-ink)" : plateVar(tone(spot) as PlateId));
  const [ax, ay] = [SIDE_X + SIDE - 60, BOTTOM_Y - 100];
  return (
    <g className="ps-base">
      <PrintDefs id={defs} plate={plate} sketch={false} />
      <rect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} rx={14} fill="var(--print-paper)" />
      <rect x={CANVAS.x} y={CANVAS.y} width={CANVAS.w} height={CANVAS.h} fill={printTone(defs, "ink", 1)} opacity={0.6} />
      <rect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} fill={printGrain(defs)} />

      <rect x={FRAME.x + 14} y={FRAME.y + 12} width={16} height={16} rx={3} fill="var(--print-ink)" />
      <rect x={FRAME.x + 40} y={FRAME.y + 16} width={74} height={8} rx={4} fill="var(--print-ink)" opacity={0.18} />
      <rect x={FRAME.x + 122} y={FRAME.y + 16} width={44} height={8} rx={4} fill="var(--print-ink)" opacity={0.18} />
      <circle cx={FRAME.x + FRAME.w - 70} cy={FRAME.y + 20} r={5} fill="none" stroke="var(--print-ink)" strokeWidth={1.8} />
      <rect x={FRAME.x + FRAME.w - 58} y={FRAME.y + 16} width={42} height={8} rx={4} fill="var(--print-ink)" opacity={0.18} />

      {TOOLS.map((y, i) => (
        <rect key={y} x={FRAME.x + 11} y={y} width={24} height={24} rx={5} fill={i === 1 ? "var(--print-ink)" : "var(--print-paper)"} stroke="var(--print-ink)" strokeWidth={1.8} />
      ))}
      <path d={DOOR_PATH} fill={faceFill(tone("space"), defs)} />
      <path d={DOOR_PATH} fill="none" stroke="var(--print-ink)" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={DOOR.x + 15} cy={DOOR.y + 24} r={2} fill="var(--print-ink)" />

      <rect x={SIDE_X + 12} y={TOP_Y + 12} width={SIDE - 50} height={8} rx={4} fill="var(--print-ink)" opacity={0.22} />
      {LAYERS.map((y, i) => (
        <g key={y}>
          <rect x={SIDE_X + 12} y={y} width={30} height={24} fill={i === 1 ? faceFill(tone("brush"), defs) : "var(--print-paper)"} />
          <rect x={SIDE_X + 12} y={y} width={30} height={24} fill="none" stroke="var(--print-ink)" strokeWidth={1.6} />
          <rect x={SIDE_X + 50} y={y + 8} width={SIDE - 74 - (i % 2) * 18} height={7} rx={3.5} fill="var(--print-ink)" opacity={0.2} />
        </g>
      ))}
      {NOTES.map(([x, y, deg]) => (
        <g key={`${x}-${y}`} transform={`rotate(${deg} ${x + 40} ${y + 22})`}>
          <rect x={x} y={y} width={NOTE_W} height={44} fill="var(--print-paper)" stroke="var(--print-ink)" strokeWidth={1.8} />
          <rect x={x + 10} y={y + 12} width={NOTE_W - 36} height={6} rx={3} fill="var(--print-ink)" opacity={0.2} />
          <rect x={x + 10} y={y + 24} width={NOTE_W - 52} height={6} rx={3} fill="var(--print-ink)" opacity={0.2} />
        </g>
      ))}
      <g transform={`rotate(-2 ${ax} ${ay})`}>
        <circle cx={ax + 26} cy={ay + 26} r={10} fill={faceFill(tone("assist"), defs)} />
        <circle cx={ax + 26} cy={ay + 26} r={10} fill="none" stroke="var(--print-ink)" strokeWidth={1.6} />
        <path d={`M${ax + 21} ${ay + 26}l4 4 7-8`} fill="none" stroke="var(--print-ink)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <path d={`M${FRAME.x} ${TOP_Y}H${FRAME.x + FRAME.w}M${RAIL_X} ${TOP_Y}V${BOTTOM_Y}M${SIDE_X} ${TOP_Y}V${BOTTOM_Y}`} fill="none" stroke="var(--print-ink)" strokeWidth={1.6} />

      <rect x={PAGE.x} y={PAGE.y} width={PAGE.w} height={PAGE.h} fill="var(--print-paper)" stroke="var(--print-ink)" strokeWidth={1.4} />
      <path d={BRUSH_DOTS} fill={dotsFill("brush")} />
      <path d={BRUSH} fill="var(--print-ink)" />
      <clipPath id={perspectiveClip}><rect x={P2.x} y={P2.y} width={P2.w} height={P2.h} /></clipPath>
      <path d={PERSPECTIVE} clipPath={`url(#${perspectiveClip})`} fill="none" stroke="var(--print-ink)" strokeWidth={1} strokeOpacity={0.45} />
      <path d={CUBE_TOP} fill="var(--print-paper)" />
      <path d={CUBE_SIDE} fill={faceFill(tone("model"), defs)} />
      <path d={CUBE_FRONT} fill={printTone(defs, "ink", 2)} />
      <path d={`${CUBE_FRONT}${CUBE_SIDE}${CUBE_TOP}`} fill="none" stroke="var(--print-ink)" strokeWidth={2} strokeLinejoin="round" />
      <path d={REVIEW_RING} fill={dotsFill("review")} />
      <path d={BALLOON_PATH} fill="var(--print-paper)" stroke="var(--print-ink)" strokeWidth={2} />
      <path d={BALLOON_TAIL} fill="var(--print-paper)" stroke="var(--print-ink)" strokeWidth={2} strokeLinejoin="round" />
      {[P1, P2, P3].map((panel) => (
        <rect key={`${panel.x}-${panel.y}`} x={num(panel.x)} y={num(panel.y)} width={num(panel.w)} height={num(panel.h)} fill="none" stroke="var(--print-ink)" strokeWidth={3} />
      ))}
      <rect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} rx={14} fill="none" stroke="var(--print-ink)" strokeWidth={3} />
    </g>
  );
}
