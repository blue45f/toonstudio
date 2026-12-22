/** CSP 합성 모드를 캔버스 합성 모드로 바꾼다. */
import { studioStandardBlendModeLabel, type StudioStandardBlendMode } from "./standard-blend";

/** 캔버스에 같은 것이 있는 CSP 합성 모드. ORA와 같은 규칙이다. */
const CANVAS_MODES: Readonly<Record<string, string>> = {
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "color-dodge": "color-dodge",
  "color-burn": "color-burn",
  "hard-light": "hard-light",
  "soft-light": "soft-light",
  difference: "difference",
  exclusion: "exclusion",
  hue: "hue",
  saturation: "saturation",
  color: "color",
  luminosity: "luminosity",
  add: "lighter",
  "glow-add": "lighter",
};

/** 캔버스에 없는 CSP 합성 모드와 대신 쓸 모드. 바탕과 색이 고르게 퍼져 있을 때 결과의 평균 차이가 가장 작은 것이다. */
const NEAREST_MODES: Readonly<Record<string, { readonly label: string; readonly nearest: StudioStandardBlendMode }>> = {
  "glow-dodge": { label: "발광 닷지", nearest: "color-dodge" },
  "linear-burn": { label: "리니어 번", nearest: "multiply" },
  "vivid-light": { label: "비비드 라이트", nearest: "hard-light" },
  "linear-light": { label: "리니어 라이트", nearest: "hard-light" },
  "pin-light": { label: "핀 라이트", nearest: "hard-light" },
  "hard-mix": { label: "하드 믹스", nearest: "hard-light" },
  subtract: { label: "빼기", nearest: "difference" },
  "darker-color": { label: "어두운 색", nearest: "darken" },
  "lighter-color": { label: "밝은 색", nearest: "lighten" },
};

export interface ClipBlendMode {
  /** 캔버스 합성 모드. 일반 합성이면 undefined다. */
  readonly canvas: string | undefined;
  /** 다른 모드로 바꿨으면 사용자에게 알릴 말. */
  readonly note: string | null;
}

/** `mode`는 판독기가 준 합성 모드의 이름이다. 일반 합성이면 null이다. */
export function clipBlendMode(mode: string | null): ClipBlendMode {
  if (mode === null) return { canvas: undefined, note: null };
  const canvas = CANVAS_MODES[mode];
  if (canvas !== undefined) return { canvas, note: null };
  const replaced = NEAREST_MODES[mode];
  if (replaced === undefined) return { canvas: undefined, note: `합성 모드(${mode === "divide" ? "나누기" : mode})는 Studio에 없어 일반 합성으로 가져왔어요.` };
  return { canvas: replaced.nearest, note: `합성 모드(${replaced.label})는 Studio에 없어 가장 가까운 '${studioStandardBlendModeLabel(replaced.nearest)}'로 가져왔어요.` };
}
