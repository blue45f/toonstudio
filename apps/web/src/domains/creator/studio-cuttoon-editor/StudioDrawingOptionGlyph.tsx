import type { ReactElement, ReactNode } from "react";

/**
 * `옵션` 값의 결과를 보여 주는 작은 그림. 읽지 않아도 고르도록 값마다 실제로 달라지는 모양을 그린다.
 * 선은 currentColor라 고른 칸·잠긴 칸의 색을 그대로 따른다. 이름은 단추가 갖고 그림은 낭독하지 않는다.
 */

const WIDTH = 32;
const HEIGHT = 22;
const STEPS = 22;
/** 같은 손떨림을 세기만 달리해 비교되게 한다(무작위가 아니라 고정값). */
const TREMBLE = [0, 0.9, -0.8, 0.5, -1, 0.9, -0.3, 1, -0.9, 0.2, 0.9, -1, 0.7, -0.5, 1, -0.9, 0.4, -0.8, 1, -0.6, 0.8, 0];

const round = (value: number) => Math.round(value * 100) / 100;
const strokeX = (t: number) => 3 + t * (WIDTH - 6);
const strokeY = (t: number) => HEIGHT / 2 + Math.sin(t * Math.PI * 2) * 5;

function trembledPath(amplitude: number): string {
  return Array.from({ length: STEPS }, (_, index) => {
    const t = index / (STEPS - 1);
    return `${index === 0 ? "M" : "L"}${round(strokeX(t))} ${round(strokeY(t) + (TREMBLE[index] ?? 0) * amplitude)}`;
  }).join("");
}

/** 굵기가 변하는 획: 가운데 선 위아래로 굵기의 반씩 벌린 면. */
function taperedPath(widthAt: (t: number) => number): string {
  const edge = (side: 1 | -1) => Array.from({ length: STEPS }, (_, index) => {
    const t = index / (STEPS - 1);
    return `${round(strokeX(t))} ${round(HEIGHT / 2 - Math.sin((t - 0.5) * Math.PI) * 3 + side * Math.max(0.5, widthAt(t)) / 2)}`;
  });
  return `M${edge(-1).join("L")}L${edge(1).reverse().join("L")}Z`;
}

const line = (d: string, extra?: { readonly dash?: string; readonly width?: number; readonly faint?: boolean }) => (
  <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={extra?.width ?? 1.75} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={extra?.dash} opacity={extra?.faint ? 0.45 : undefined} />
);
const face = (d: string, faint = false, transform?: string) => (
  <path key={`${d}${transform ?? ""}`} d={d} fill="currentColor" opacity={faint ? 0.45 : undefined} transform={transform} />
);
const dot = (cx: number, cy: number, r: number, faint = false) => (
  <circle key={`${cx}-${cy}-${r}`} cx={cx} cy={cy} r={r} fill="currentColor" opacity={faint ? 0.4 : undefined} />
);
const OFF_SLASH = "M7 18L25 4";
const SPEAKER = "M5 8.5h3.5L13 4.5v13L8.5 13.5H5z";
const petals = (count: number, d: string) => Array.from({ length: count }, (_, index) => face(d, false, `rotate(${(360 / count) * index} 16 11)`));

const GLYPHS: Readonly<Record<string, Readonly<Record<string, ReactNode>>>> = {
  stabilizer: {
    "0": line(trembledPath(3.2)),
    "1": line(trembledPath(1.7)),
    "2": line(trembledPath(0.7)),
    "3": line(trembledPath(0), { width: 2.25 }),
  },
  pressure: {
    linear: face(taperedPath((t) => 1 + t * 7)),
    "soft-ink": face(taperedPath((t) => 1 + Math.sqrt(t) * 8.5)),
    "firm-gpen": face(taperedPath((t) => 1 + t ** 4 * 7)),
    "expressive-brush": face(taperedPath((t) => 0.6 + Math.sin(t * Math.PI) ** 2 * 11)),
  },
  symmetry: {
    none: face("M10 17C10 10 14 5 22 4C22 12 18 16 10 17Z"),
    vertical: <>{line("M16 2V20", { dash: "2 3", width: 1.25, faint: true })}{face("M13 17H5L13 5Z")}{face("M19 17H27L19 5Z", true)}</>,
    horizontal: <>{line("M4 11H28", { dash: "2 3", width: 1.25, faint: true })}{face("M8 9H24L8 2Z")}{face("M8 13H24L8 20Z", true)}</>,
    radial: petals(5, "M16 10C14 7 14.4 4 16 1.5C17.6 4 18 7 16 10Z"),
    kaleidoscope: <>{petals(6, "M16 10.5L13.4 5L16 1Z")}{line("M16 1L24.7 6V16L16 21L7.3 16V6Z", { width: 1.25, faint: true })}</>,
    silk: <>{["M16 20C2 16 4 4 13 3", "M16 20C6 15 8 8 14 6", "M16 20C30 16 28 4 19 3", "M16 20C26 15 24 8 18 6"].map((d) => line(d, { width: 1.25 }))}</>,
  },
  foley: {
    "silent-focus": <>{face(SPEAKER)}{line("M18 8L24 14M24 8L18 14")}</>,
    "quiet-atelier": <>{face(SPEAKER)}{line("M17 8C18.6 9.8 18.6 12.2 17 14")}</>,
    "lively-asmr": <>{face(SPEAKER)}{line("M17 8C18.6 9.8 18.6 12.2 17 14")}{line("M20.5 5.5C23.6 8.6 23.6 13.4 20.5 16.5")}{line("M24 3C28.6 7.6 28.6 14.4 24 19")}</>,
  },
  "nib-vfx": {
    off: <>{line("M3 15C9 7 14 7 20 11")}</>,
    subtle: <>{line("M3 15C9 7 14 7 20 11")}{dot(21, 11.5, 2.5)}{dot(21, 11.5, 5.5, true)}</>,
    vivid: <>{line("M3 15C9 7 14 7 20 11")}{dot(21, 11.5, 3.5)}{dot(27, 7, 1.5)}{dot(28, 13, 1.2)}{dot(24.5, 18, 1.5)}{dot(22, 4, 1.1)}</>,
  },
  tactile: {
    off: line("M4 11H28", { width: 5 }),
    sculpted: <>{line("M4 10H28", { width: 5 })}{line("M5 15.5H29", { width: 2, faint: true })}</>,
    vivid: <>{line("M4 8H28", { width: 6 })}{line("M5 15H29", { width: 4, faint: true })}{line("M6 19.5H30", { width: 1.5, faint: true })}</>,
  },
  "light-angle": {
    "top-left": <>{dot(18, 13, 6, true)}{dot(8, 5, 2.5)}{line("M11 7.5L13 9", { width: 1.25 })}</>,
    top: <>{dot(16, 14, 6, true)}{dot(16, 3.5, 2.5)}{line("M16 6.8V7.6", { width: 1.25 })}</>,
    "top-right": <>{dot(14, 13, 6, true)}{dot(24, 5, 2.5)}{line("M21 7.5L19 9", { width: 1.25 })}</>,
    rim: <>{dot(15, 11, 6, true)}{line("M19 5.4A7 7 0 0 1 17 17.6", { width: 2.5 })}{dot(26, 16, 2.5)}</>,
  },
};

const FOIL_TONE: Readonly<Record<string, string>> = { gold: "text-warn", silver: "text-fg-3", emerald: "text-good", "rose-gold": "text-bad" };

export function StudioDrawingOptionGlyph({ group, value }: { readonly group: string; readonly value: string }): ReactElement {
  const foil = group === "metallic-pigment";
  return (
    <svg aria-hidden="true" focusable="false" width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} data-studio-option-glyph={`${group}:${value}`} className={foil ? FOIL_TONE[value] : undefined}>
      {foil
        ? value === "none"
          ? <>{line("M9 4H23V18H9Z", { width: 1.25, faint: true })}{line(OFF_SLASH, { width: 1.25 })}</>
          : <>{face("M9 4H23V18H9Z")}{line("M13 14L19 8", { width: 1.25 })}</>
        : GLYPHS[group]?.[value]}
    </svg>
  );
}
