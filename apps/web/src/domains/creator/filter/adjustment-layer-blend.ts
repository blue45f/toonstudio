/** 보정 레이어가 보정한 색을 보정하기 전의 색에 섞는 식. 색은 0~255이고, 더하기(발광)의 결과는 255를 넘을 수 있다. */
import { blendExtendedRgb, isStudioExtendedBlendModeId, type StudioExtendedBlendModeId } from "../studio-extended-blend";

import type { StudioAdjustmentLayerBlendMode } from "./adjustment-layer-plan";

type Rgb = readonly [number, number, number];
type StandardBlendMode = Exclude<StudioAdjustmentLayerBlendMode, StudioExtendedBlendModeId>;

function luminance(red: number, green: number, blue: number): number {
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}

function clipColor(red: number, green: number, blue: number): [number, number, number] {
  const lightness = luminance(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const maximum = Math.max(red, green, blue);
  if (minimum < 0) {
    const divisor = lightness - minimum;
    if (divisor !== 0) {
      red = lightness + ((red - lightness) * lightness) / divisor;
      green = lightness + ((green - lightness) * lightness) / divisor;
      blue = lightness + ((blue - lightness) * lightness) / divisor;
    }
  }
  if (maximum > 255) {
    const divisor = maximum - lightness;
    if (divisor !== 0) {
      red = lightness + ((red - lightness) * (255 - lightness)) / divisor;
      green = lightness + ((green - lightness) * (255 - lightness)) / divisor;
      blue = lightness + ((blue - lightness) * (255 - lightness)) / divisor;
    }
  }
  return [red, green, blue];
}

function setLuminance(
  color: Rgb,
  nextLuminance: number,
): [number, number, number] {
  const delta = nextLuminance - luminance(color[0], color[1], color[2]);
  return clipColor(color[0] + delta, color[1] + delta, color[2] + delta);
}

function saturation(red: number, green: number, blue: number): number {
  return Math.max(red, green, blue) - Math.min(red, green, blue);
}

function setSaturation(
  color: Rgb,
  nextSaturation: number,
): [number, number, number] {
  const entries = color.map((value, index) => ({ value, index }))
    .sort((left, right) => left.value - right.value);
  const output: [number, number, number] = [0, 0, 0];
  const minimum = entries[0]!;
  const middle = entries[1]!;
  const maximum = entries[2]!;
  if (maximum.value > minimum.value) {
    output[middle.index] =
      ((middle.value - minimum.value) * nextSaturation) / (maximum.value - minimum.value);
    output[maximum.index] = nextSaturation;
  }
  output[minimum.index] = 0;
  return output;
}

function blendChannel(
  mode: Exclude<StandardBlendMode, "color" | "luminosity" | "hue" | "saturation">,
  base: number,
  blend: number,
): number {
  switch (mode) {
    case "normal":
      return blend;
    case "multiply":
      return (base * blend) / 255;
    case "screen":
      return 255 - ((255 - base) * (255 - blend)) / 255;
    case "overlay":
      return base <= 127.5
        ? (2 * base * blend) / 255
        : 255 - (2 * (255 - base) * (255 - blend)) / 255;
    case "soft-light": {
      const source = blend / 255;
      const destination = base / 255;
      const value = source <= 0.5
        ? destination - (1 - 2 * source) * destination * (1 - destination)
        : destination + (2 * source - 1)
          * ((destination <= 0.25
            ? ((16 * destination - 12) * destination + 4) * destination
            : Math.sqrt(destination)) - destination);
      return value * 255;
    }
    case "hard-light":
      return blend <= 127.5
        ? (2 * base * blend) / 255
        : 255 - (2 * (255 - base) * (255 - blend)) / 255;
    case "darken":
      return Math.min(base, blend);
    case "lighten":
      return Math.max(base, blend);
    case "color-dodge":
      return base === 0 ? 0 : blend === 255 ? 255 : Math.min(255, base * 255 / (255 - blend));
    case "color-burn":
      return base === 255 ? 255 : blend === 0 ? 0 : 255 - Math.min(255, (255 - base) * 255 / blend);
    case "difference":
      return Math.abs(base - blend);
    case "exclusion":
      return base + blend - 2 * base * blend / 255;
    // 넘친 빛은 불투명도를 건 뒤에 자른다. 먼저 자르면 반투명하게 걸었을 때 화면의 더하기(발광)보다 어두워진다.
    case "lighter":
      return base + blend;
  }
}

function blendRgb(mode: StandardBlendMode, base: Rgb, filtered: Rgb): [number, number, number] {
  if (mode === "hue") {
    return setLuminance(
      setSaturation(filtered, saturation(base[0], base[1], base[2])),
      luminance(base[0], base[1], base[2]),
    );
  }
  if (mode === "color") {
    return setLuminance(filtered, luminance(base[0], base[1], base[2]));
  }
  if (mode === "saturation") {
    return setLuminance(
      setSaturation(base, saturation(filtered[0], filtered[1], filtered[2])),
      luminance(base[0], base[1], base[2]),
    );
  }
  if (mode === "luminosity") {
    return setLuminance(base, luminance(filtered[0], filtered[1], filtered[2]));
  }
  return [
    blendChannel(mode, base[0], filtered[0]),
    blendChannel(mode, base[1], filtered[1]),
    blendChannel(mode, base[2], filtered[2]),
  ];
}

/** `mode`로 두 색을 섞는 함수. 화소마다 모드의 종류를 다시 묻지 않도록 먼저 골라 둔다. */
export function studioAdjustmentLayerBlender(mode: StudioAdjustmentLayerBlendMode): (base: Rgb, filtered: Rgb) => [number, number, number] {
  if (isStudioExtendedBlendModeId(mode)) return (base, filtered) => blendExtendedRgb(mode, base, filtered);
  return (base, filtered) => blendRgb(mode, base, filtered);
}
