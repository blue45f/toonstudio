import { CANVAS_W } from "../studio-assets";

import type { PanelLayoutPreset } from "../canvas/panel-layouts";

const SEA = "var(--spectrum-pigment-collab)";
const VERMILION = "var(--spectrum-pigment-draw)";
const INK = "var(--spectrum-pigment-3d)";
const FRAME_COLORS = [SEA, VERMILION, INK, "var(--spectrum-pigment-character)"] as const;

/** 사선은 실제 컷의 왼쪽 60%, 오른쪽 40%를 잇는다. */
export function CutActionPicture({ action }: { readonly action: "add" | "diagonal" | "vertical" | "horizontal" | "merge" }) {
  return (
    <svg width={action === "merge" ? 74 : 50} height={32} viewBox={action === "merge" ? "0 0 78 34" : "0 0 52 34"}
      aria-hidden="true" focusable="false" data-cut-picture={action} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"
      className="shrink-0" fillOpacity=".27">
      {action === "add" ? <>
        <path d="M3 3H44V29H3Z" fill={INK} stroke={INK} />
        <path d="M3 24L15 13L24 22L30 16L43 29H3Z" fill={INK} stroke={INK} strokeWidth="1.4" />
        <circle cx="34" cy="10" r="3.5" fill="var(--spectrum-pigment-character)" fillOpacity="1" />
        <circle cx="42" cy="24" r="9" fill={VERMILION} fillOpacity="1" />
        <path d="M38 24H46M42 20V28" stroke="var(--spectrum-pigment-draw-on)" strokeWidth="2.2" />
      </> : null}
      {action === "diagonal" ? <>
        <path d="M3 2H49V12L3 18Z" stroke={VERMILION} fill={VERMILION} />
        <path d="M3 22L49 16V32H3Z" stroke={SEA} fill={SEA} />
      </> : null}
      {action === "vertical" ? <>
        <path d="M3 2H23V32H3Z" stroke={SEA} fill={SEA} />
        <path d="M29 2H49V32H29Z" stroke={VERMILION} fill={VERMILION} />
      </> : null}
      {action === "horizontal" ? <>
        <path d="M3 2H49V14H3Z" stroke={SEA} fill={SEA} />
        <path d="M3 20H49V32H3Z" stroke={VERMILION} fill={VERMILION} />
      </> : null}
      {action === "merge" ? <>
        <path d="M2 3H28V15H2Z" fill={SEA} stroke={SEA} />
        <path d="M2 19H28V31H2Z" fill={VERMILION} stroke={VERMILION} />
        <path d="M33 17H44M39 12L44 17L39 22" fill="none" stroke="currentColor" />
        <path d="M50 3H76V31H50Z" fill={INK} stroke={INK} />
      </> : null}
    </svg>
  );
}

/** 실제 컷과 미리 들어갈 말풍선을 원고 비율대로 줄인다. */
export function CutLayoutPicture({ layout }: { readonly layout: PanelLayoutPreset }) {
  return (
    <svg viewBox={`0 0 ${CANVAS_W} ${layout.canvasH}`} aria-hidden="true" focusable="false" className="h-14 w-10 shrink-0">
      {layout.frames.map((frame, index) => {
        const pigment = FRAME_COLORS[index % FRAME_COLORS.length];
        return (
          <rect key={`${frame.x}-${frame.y}`} x={frame.x} y={frame.y} width={frame.width} height={frame.height} fill={pigment} fillOpacity=".3" stroke={pigment}
            strokeWidth={CANVAS_W / 44} strokeLinejoin="round" />
        );
      })}
      {layout.bubbles?.map(({ x, y, width, height, variant }) => (
        <path key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${width / 24} ${height / 16})`}
          d={variant === "box" ? "M0 0H24V16H0Z" : "M0 7C0-2 24-2 24 7Q24 14 11 13L6 16L7 13Q0 12 0 7Z"}
          stroke="currentColor" fill="var(--color-card)" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}