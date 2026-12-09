import { useId } from "react";
import type { CameraAngle, CameraSceneKind } from "./direction-camera-model";

/** 모든 도형은 이 연습용으로 만든 원본이다. 외부 원고·텍스처를 요청하지 않는다. */
export function CameraFigure({ x = 320, y = 185, accent = false }: { x?: number; y?: number; accent?: boolean }) {
  return <g transform={`translate(${x} ${y})`} stroke="var(--color-fg)" strokeWidth="2.5" strokeLinejoin="round">
    <path d="M-20 93 L-24 146 L-9 146 L-2 100 L5 146 L21 146 L17 93" fill="var(--color-fg-2)" />
    <path d="M-25 29 Q0 17 25 29 L37 83 L23 89 L15 54 L19 101 L-20 101 L-17 54 L-29 88 L-42 81 Z" fill={accent ? "var(--color-accent-soft)" : "var(--color-panel)"} />
    <path d="M-27 91 L4 72 L23 96 L-9 115 Z" fill="var(--color-raised)" />
    <path d="M-27 91 L-2 94 L4 72" fill="none" />
    <ellipse cy="-4" rx="28" ry="32" fill="var(--color-panel)" />
    <path d="M-27 -8 Q-32 -39 0 -40 Q32 -38 27 -9 L12 -21 L-8 -14 L-17 -23 Z" fill="var(--color-fg-2)" />
    <path d="M-16 -3 L-8 -4 M8 -4 L16 -3" fill="none" strokeLinecap="round" />
    <circle cx="-12" cy="1" r="1.8" fill="var(--color-fg)" stroke="none" />
    <circle cx="12" cy="1" r="1.8" fill="var(--color-fg)" stroke="none" />
    <path d="M-7 15 Q0 20 8 14" fill="none" strokeLinecap="round" />
    <path d="M-25 147 L-7 147 M5 147 L25 147" strokeWidth="5" strokeLinecap="round" />
  </g>;
}

export function CameraScene({ scene = "station", alternate = false }: { scene?: CameraSceneKind; alternate?: boolean }) {
  return <g>
    <rect x="-600" y="-600" width="1800" height="1450" fill="var(--color-raised)" />
    <path d="M-600 260 H1200 V850 H-600Z" fill="var(--color-panel)" />
    <g fill="var(--color-accent-soft)" stroke="var(--color-line-strong)" strokeWidth="3">
      {scene === "station" && <>
        <path d="M-250 280 V80 H-40 V280 M420 280 V45 H800 V280" />
        <path d="M-260 80 L-130 15 L-28 80 M410 45 L610 -30 L810 45" />
        <rect x="475" y="94" width="110" height="130" rx="7" />
        <rect x="628" y="94" width="110" height="130" rx="7" />
        <path d="M-500 370 H1100 M-500 408 H1100" fill="none" />
        <path d="M60 280 V135 H200 M60 175 H200" fill="none" />
        <rect x="90" y="135" width="110" height="40" rx="5" />
      </>}
      {scene === "garden" && <>
        <path d="M-80 300 V150 M90 290 V170 M550 285 V120 M760 290 V155" fill="none" strokeWidth="12" />
        {[-80, 90, 550, 760].map((x, index) => <circle key={x} cx={x} cy={index % 2 ? 125 : 90} r={index % 2 ? 62 : 85} />)}
        <path d="M180 660 Q420 400 390 270 H320 Q340 400 -10 660Z" />
        <path d="M430 280 H550 M440 280 V320 M540 280 V320 M430 250 H550" fill="none" strokeWidth="7" />
      </>}
      {scene === "room" && <>
        <path d="M-300 -100 H900 V290 H-300Z" />
        <path d="M-300 290 L-600 650 M900 290 L1200 650" fill="none" />
        <rect x="30" y="50" width="175" height="150" fill="var(--color-panel)" />
        <path d="M117 50 V200 M30 125 H205" fill="none" />
        <path d="M460 320 V230 H730 V320 M485 320 V400 M705 320 V400" fill="none" strokeWidth="8" />
        <path d="M590 230 V170 M570 170 H610 L600 130 H580Z" fill="var(--color-panel)" />
      </>}
    </g>
    <ellipse cx="320" cy="338" rx="49" ry="9" fill="var(--color-line)" />
    <CameraFigure accent={alternate} />
    {alternate && <CameraFigure x={415} y={205} />}
  </g>;
}

export function CameraFrame({ title, description, viewBox, scene, alternate }: {
  title: string;
  description: string;
  viewBox: string;
  scene?: CameraSceneKind;
  alternate?: boolean;
}) {
  const id = useId();
  return <svg className="direction-camera-frame" role="img" aria-labelledby={`${id}-title ${id}-description`} viewBox={viewBox} data-camera-viewbox={viewBox}>
    <title id={`${id}-title`}>{title}</title><desc id={`${id}-description`}>{description}</desc>
    <CameraScene scene={scene} alternate={alternate} />
  </svg>;
}

export function CameraAngleFigure({ angle, alternate }: { angle: CameraAngle; alternate: boolean }) {
  const view = {
    eye: { horizon: 155, headY: 105, headRx: 27, headRy: 31, bodyY: 138, bodyBottom: 242, foot: 310, top: 0 },
    high: { horizon: 60, headY: 110, headRx: 33, headRy: 27, bodyY: 130, bodyBottom: 219, foot: 268, top: 13 },
    bird: { horizon: -120, headY: 143, headRx: 43, headRy: 34, bodyY: 156, bodyBottom: 197, foot: 232, top: 30 },
    low: { horizon: 278, headY: 106, headRx: 23, headRy: 27, bodyY: 133, bodyBottom: 239, foot: 322, top: -8 },
    worm: { horizon: 420, headY: 126, headRx: 21, headRy: 21, bodyY: 142, bodyBottom: 232, foot: 322, top: -13 },
  }[angle];
  const x = alternate ? 190 : 160;
  return <g>
    <rect width="320" height="360" fill="var(--color-raised)" />
    <path d={`M0 ${view.horizon} H320 V360 H0Z`} fill="var(--color-panel)" />
    {[0, 80, 160, 240, 320].map((end) => <path key={end} d={`M${x} ${view.horizon} L${end} 360`} stroke="var(--color-line)" fill="none" />)}
    <g stroke="var(--color-fg)" strokeWidth="3" strokeLinejoin="round">
      <ellipse cx={x} cy={view.foot + 5} rx={angle === "bird" ? 46 : 58} ry="10" fill="var(--color-line)" stroke="none" />
      <path d={`M${x - 19} ${view.bodyBottom - 5} L${x - 30} ${view.foot} H${x - 8} L${x} ${view.bodyBottom + 25} L${x + 12} ${view.foot} H${x + 35} L${x + 19} ${view.bodyBottom - 5}`} fill="var(--color-fg-2)" />
      <path d={`M${x - 29} ${view.bodyY} Q${x} ${view.bodyY - 14} ${x + 29} ${view.bodyY} L${x + 47} ${view.bodyBottom - 15} L${x + 32} ${view.bodyBottom - 8} L${x + 23} ${view.bodyY + 41} L${x + 22} ${view.bodyBottom} H${x - 23} L${x - 22} ${view.bodyY + 40} L${x - 36} ${view.bodyBottom - 5} L${x - 50} ${view.bodyBottom - 13}Z`} fill="var(--color-accent-soft)" />
      <ellipse cx={x} cy={view.headY} rx={view.headRx} ry={view.headRy} fill="var(--color-panel)" />
      <path d={`M${x - view.headRx} ${view.headY - 8} Q${x} ${view.headY - view.headRy * 1.7} ${x + view.headRx} ${view.headY - 8} Q${x} ${view.headY - 15 + view.top} ${x - view.headRx} ${view.headY - 8}`} fill="var(--color-fg-2)" />
      {angle !== "bird" && <>
        <path d={`M${x - 14} ${view.headY + 2 - view.top / 2} h6 M${x + 9} ${view.headY + 2 - view.top / 2} h6`} strokeLinecap="round" />
        <path d={`M${x - 6} ${view.headY + 14 - view.top / 2} q6 4 12 0`} fill="none" />
      </>}
      {alternate && <path d={`M${x - 18} ${view.bodyY + 35} l38 5 -5 28 -39 -4Z`} fill="var(--color-panel)" />}
    </g>
  </g>;
}
