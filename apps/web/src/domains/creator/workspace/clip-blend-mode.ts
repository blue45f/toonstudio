/**
 * CSP 합성 모드를 캔버스 합성 모드로 바꾼다.
 *
 * 캔버스의 모드는 섞은 결과를 알파로 바탕과 나눈다. CSP도 대부분 그렇지만 발광 계열은 색에 먼저 알파를 곱하고 결과를 나누지 않으며, 캔버스의
 * `lighter`는 발광 쪽 식이다. 캔버스에 없는 모드 가운데 색을 미리 바꿔 두면 같은 결과가 나오는 것은 그렇게 옮기고, 나머지는 가장 가까운 것을 쓴다.
 */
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
const NEAREST_MODES: Readonly<Record<string, { readonly label: string; readonly nearest: StudioStandardBlendMode; readonly colors?: ClipBlendColors }>> = {
  "glow-dodge": { label: "발광 닷지", nearest: "color-dodge" },
  "linear-burn": { label: "리니어 번", nearest: "multiply" },
  "vivid-light": { label: "비비드 라이트", nearest: "hard-light" },
  "linear-light": { label: "리니어 라이트", nearest: "hard-light" },
  "pin-light": { label: "핀 라이트", nearest: "hard-light" },
  "hard-mix": { label: "하드 믹스", nearest: "hard-light" },
  subtract: { label: "빼기", nearest: "multiply", colors: "inverted" },
  "darker-color": { label: "어두운 색", nearest: "darken" },
  "lighter-color": { label: "밝은 색", nearest: "lighten" },
};

/** 얹기 전에 바꿔 둘 색: 그대로, 뒤집은 색, 알파와 불투명도를 미리 곱해 불투명하게 만든 색. */
export type ClipBlendColors = "kept" | "inverted" | "premultiplied";

/** 레이어의 색을 바꿔 얹는 CSP 합성 모드. */
export const CLIP_RECOLORED_MODES: ReadonlySet<string | null> = new Set(["divide", "subtract", "glow-dodge"]);

export interface ClipBlendMode {
  /** 캔버스 합성 모드. 일반 합성이면 undefined다. */
  readonly canvas: string | undefined;
  readonly colors: ClipBlendColors;
  /** 다른 모드로 바꿨으면 사용자에게 알릴 말. */
  readonly note: string | null;
}

/** 합성할 레이어의 그림. */
export interface ClipBlendImage {
  /** RGBA. */
  readonly pixels: Uint8Array;
  /** 레이어의 불투명도(0~1). */
  readonly opacity: number;
  /** 레이어의 알파로 다른 레이어를 자르는지. 그러면 알파를 색에 곱해 없앨 수 없다. */
  readonly isShape: boolean;
}

/** 더하기를 견줄 바탕의 밝기와, 그림에서 볼 화소의 최대 수. */
const BACKDROPS = [0.1, 0.3, 0.5, 0.7, 0.9] as const;
const MAX_SAMPLES = 4096;

/**
 * 더하기(`B + α·min(1 − B, C)`)를 `lighter`(`B + αC`)와 스크린(`B + αC(1 − B)`) 가운데 어느 쪽으로 옮길지. 불투명한 곳은 `lighter`가 똑같고, 밝고
 * 반투명한 곳은 스크린이 가깝다. 바탕의 밝기가 고르게 퍼져 있다고 보고 제곱 오차가 작은 쪽을 고른다.
 */
function isAddNearerScreen({ pixels, opacity }: ClipBlendImage): boolean {
  let lighter = 0;
  let screen = 0;
  const stride = Math.max(1, Math.floor(pixels.length / 4 / MAX_SAMPLES)) * 4;
  for (let index = 0; index + 3 < pixels.length; index += stride) {
    const alpha = ((pixels[index + 3] ?? 0) / 255) * opacity;
    if (alpha <= 0) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      const color = (pixels[index + channel] ?? 0) / 255;
      for (const backdrop of BACKDROPS) {
        const added = alpha * Math.min(1 - backdrop, color);
        lighter += (Math.min(1 - backdrop, alpha * color) - added) ** 2;
        screen += (alpha * color * (1 - backdrop) - added) ** 2;
      }
    }
  }
  return screen < lighter;
}

/** `mode`는 판독기가 준 합성 모드의 이름이고, 일반 합성이면 null이다. `image`는 획이나 도형으로 옮기는 레이어면 적지 않는다. */
export function clipBlendMode(mode: string | null, image?: ClipBlendImage): ClipBlendMode {
  if (mode === null) return { canvas: undefined, colors: "kept", note: null };
  if (mode === "add" && image !== undefined && isAddNearerScreen(image)) {
    return { canvas: "screen", colors: "kept", note: `합성 모드(더하기)는 반투명한 곳의 계산이 Studio와 달라, 이 레이어에서 더 가까운 '${studioStandardBlendModeLabel("screen")}'으로 가져왔어요.` };
  }
  const canvas = CANVAS_MODES[mode];
  if (canvas !== undefined) return { canvas, colors: "kept", note: null };
  if (mode === "divide") {
    return { canvas: "color-dodge", colors: "inverted", note: `합성 모드(나누기)는 Studio에 없어, 색을 뒤집으면 결과가 같은 '${studioStandardBlendModeLabel("color-dodge")}'로 가져왔어요.` };
  }
  if (mode === "glow-dodge" && image !== undefined && !image.isShape) {
    return {
      canvas: "color-dodge",
      colors: "premultiplied",
      note: `합성 모드(발광 닷지)는 Studio에 없어, 투명도와 불투명도를 색에 넣으면 결과가 같은 '${studioStandardBlendModeLabel("color-dodge")}'로 가져왔어요.`,
    };
  }
  const replaced = NEAREST_MODES[mode];
  if (replaced === undefined) return { canvas: undefined, colors: "kept", note: `합성 모드(${mode})는 Studio에 없어 일반 합성으로 가져왔어요.` };
  return {
    canvas: replaced.nearest,
    colors: replaced.colors ?? "kept",
    note: `합성 모드(${replaced.label})는 Studio에 없어 가장 가까운 '${studioStandardBlendModeLabel(replaced.nearest)}'로 가져왔어요.`,
  };
}

/**
 * 그림의 화소를 `colors`대로 바꾼다(받은 버퍼에 쓴다). 투명한 화소는 그대로 둔다.
 *
 * 바꾼 색은 바탕과 섞여야 맞는 색이 된다. 한 장으로 합치는 폴더에는 아직 아무것도 그리지 않은 곳이 있고, 거기서는 섞지 않은 색이 그대로 보인다. `groundAt`은
 * 화소가 놓일 곳에 이미 그린 것의 알파(0~255)를 주고, 없으면 모두 불투명한 것으로 본다. 투명한 곳에는 원래 색을 남기고, 그 사이는 잇는다.
 *
 * 알파를 색에 넣은 그림은 반투명한 바탕을 원본보다 진하게 만든다. 그래서 바탕이 거의 불투명할 때만 넣는다. 네제곱은 흰 바탕과 검은 바탕에서 난 차이의 합이
 * 가장 작은 값에 가깝다.
 */
export function applyClipBlendColors({ pixels, opacity }: Pick<ClipBlendImage, "pixels" | "opacity">, colors: ClipBlendColors, groundAt?: (pixel: number) => number): void {
  if (colors === "kept") return;
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const alpha = pixels[index + 3] ?? 0;
    if (alpha === 0) continue;
    const ground = groundAt === undefined ? 1 : groundAt(index / 4) / 255;
    const drawn = (alpha * opacity) / 255;
    const laid = drawn + ground ** 4 * (1 - drawn);
    for (let channel = index; channel < index + 3; channel += 1) {
      const value = pixels[channel] ?? 0;
      pixels[channel] = Math.round(colors === "inverted" ? value + (255 - 2 * value) * ground : (value * drawn) / laid);
    }
    if (colors === "premultiplied") pixels[index + 3] = Math.round(laid * 255);
  }
}
