/**
 * CSP 합성 모드를 Studio 합성 모드로 바꾼다.
 *
 * 두 앱은 대개 섞은 색을 레이어의 알파로 바탕과 나누므로, 섞는 식이 같은 모드는 이름만 옮긴다. 발광 계열은 색에 알파를 먼저 곱하고 섞은 결과를 나누지 않는다.
 * 그 가운데 더하기(발광)은 캔버스의 `lighter`와 식이 같다. 발광 닷지는 Studio에 없어, 그림의 색에 알파를 곱해 불투명하게 만든 다음 색상 닷지로 얹는다.
 */
import { studioStandardBlendModeLabel } from "./standard-blend";

/** 이름과 식이 Studio와 같은 CSP 합성 모드. */
const SHARED_MODES: ReadonlySet<string> = new Set([
  "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion",
  "hue", "saturation", "color", "luminosity",
  "linear-burn", "vivid-light", "linear-light", "pin-light", "hard-mix", "darker-color", "lighter-color", "subtract", "divide",
]);

/** 식은 같고 이름이 다른 CSP 합성 모드와 Studio의 이름. */
const RENAMED_MODES: ReadonlyMap<string, string> = new Map([["add", "linear-dodge"], ["glow-add", "lighter"]]);

/** 알파를 색에 넣어 얹는 CSP 합성 모드(발광 닷지). 이렇게 얹으려면 바탕이 얼마나 차 있는지 알아야 한다. */
export const CLIP_BAKED_MODE = "glow-dodge";

export interface ClipBlendMode {
  /** Studio 합성 모드. 일반 합성이면 undefined다. */
  readonly mode: string | undefined;
  /** 그림의 알파와 레이어의 불투명도를 색에 넣어 얹는지(`bakeClipAlpha`). 넣은 다음에는 불투명도를 다시 걸지 않는다. */
  readonly isBaked: boolean;
  /** 다른 모드로 바꿨으면 사용자에게 알릴 말. */
  readonly note: string | null;
}

/**
 * `mode`는 판독기가 준 합성 모드의 이름이고, 일반 합성이면 null이다. `canBake`는 알파를 색에 넣어 없애도 되는지다. 획이나 도형으로 옮기는 레이어와, 알파로 다른
 * 레이어를 자르는 그림은 그럴 수 없다.
 */
export function clipBlendMode(mode: string | null, canBake = false): ClipBlendMode {
  if (mode === null) return { mode: undefined, isBaked: false, note: null };
  const same = SHARED_MODES.has(mode) ? mode : RENAMED_MODES.get(mode);
  if (same !== undefined) return { mode: same, isBaked: false, note: null };
  if (mode !== CLIP_BAKED_MODE) return { mode: undefined, isBaked: false, note: `합성 모드(${mode})는 Studio에 없어 일반 합성으로 가져왔어요.` };
  const label = studioStandardBlendModeLabel("color-dodge");
  return {
    mode: "color-dodge",
    isBaked: canBake,
    note: canBake
      ? `합성 모드(발광 닷지)는 Studio에 없어, 투명도와 불투명도를 색에 넣으면 결과가 같은 '${label}'로 가져왔어요.`
      : `합성 모드(발광 닷지)는 Studio에 없어 가장 가까운 '${label}'로 가져왔어요.`,
  };
}

/**
 * 알파와 불투명도를 색에 곱하고 그림을 불투명하게 만든다(받은 버퍼에 쓴다). 투명한 화소는 그대로 둔다.
 *
 * 이렇게 만든 색은 바탕과 섞여야 맞는 색이 된다. 한 장으로 합치는 폴더에는 아직 아무것도 그리지 않은 곳이 있고, 거기서는 섞지 않은 색이 그대로 보인다. `groundAt`은
 * 화소가 놓일 곳에 이미 그린 것의 알파(0~255)를 주고, 없으면 모두 불투명한 것으로 본다. 투명한 곳에는 원래 색과 알파를 남기고, 그 사이는 잇는다.
 *
 * 불투명해진 그림은 반투명한 바탕을 원본보다 진하게 만든다. 그래서 바탕이 거의 불투명할 때만 넣는다. 네제곱은 흰 바탕과 검은 바탕에서 난 차이의 합이
 * 가장 작은 값에 가깝다.
 */
export function bakeClipAlpha(pixels: Uint8Array, opacity: number, groundAt?: (pixel: number) => number): void {
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const alpha = pixels[index + 3] ?? 0;
    if (alpha === 0) continue;
    const ground = groundAt === undefined ? 1 : groundAt(index / 4) / 255;
    const drawn = (alpha * opacity) / 255;
    const laid = drawn + ground ** 4 * (1 - drawn);
    for (let channel = index; channel < index + 3; channel += 1) pixels[channel] = Math.round(((pixels[channel] ?? 0) * drawn) / laid);
    pixels[index + 3] = Math.round(laid * 255);
  }
}
