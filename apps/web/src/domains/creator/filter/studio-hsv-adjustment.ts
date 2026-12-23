/**
 * HSV로 옮기는 색조·채도·명도 보정. 조정 레이어 `hsl`의 `colorModel`이 "hsv"일 때 쓴다.
 *
 * 명도는 가장 밝은 채널의 값이다. 명도를 올리면 남은 만큼 밝아지면서 채도가 함께 줄고, 채도를 올리면 색이 밝아지기도 한다. CLIP STUDIO PAINT의
 * 색상·채도·명도 보정과 같은 식이고(`.clip` 설계 문서 3.10절), 정수로 계산하는 원본과는 채널마다 최대 3단계 안에서 같다.
 */
import type { StudioImageDataLike } from "./filters";

export interface StudioHsvAdjustment {
  /** 색조를 돌리는 각도(도). */
  readonly hue: number;
  /** 채도 −100~100. */
  readonly saturation: number;
  /** 명도 −100~100. */
  readonly value: number;
}

const share = (percent: number): number => Math.min(1, Math.max(-1, percent / 100));

/** 픽셀 버퍼에 그 자리에서 적용한다. 알파는 그대로 둔다. */
export function applyStudioHsvAdjustment({ data }: StudioImageDataLike, { hue, saturation, value }: StudioHsvAdjustment): void {
  const [turn, colorful, bright] = [hue / 60, share(saturation), share(value)];
  if (turn === 0 && colorful === 0 && bright === 0) return;
  for (let at = 0; at < data.length; at += 4) {
    const [red, green, blue] = [data[at]! / 255, data[at + 1]! / 255, data[at + 2]! / 255];
    let light = Math.max(red, green, blue);
    const range = light - Math.min(red, green, blue);
    let color = light === 0 ? 0 : range / light;
    let angle = turn;
    if (range > 0) {
      if (light === red) angle += (green - blue) / range;
      else if (light === green) angle += 2 + (blue - red) / range;
      else angle += 4 + (red - green) / range;
    }

    if (bright > 0) {
      light += (1 - light) * bright;
      color *= 1 - bright;
    } else light *= 1 + bright;

    if (colorful < 0) {
      // 빠진 채도의 절반만큼 어두워진다.
      light *= 1 + (color * colorful) / 2;
      color *= 1 + colorful;
    } else if (color > 0 && light > 0) {
      // 더한 채도만큼 밝아지고, 더 밝아질 곳이 없으면 채도도 그만큼만 오른다.
      const added = (1 - color) * colorful;
      const allowed = Math.min(1, (1 - light) / Math.max(added * light, Number.EPSILON));
      color += added * allowed;
      light += added * light * allowed;
    }

    const sector = Math.floor(angle);
    const past = angle - sector;
    const [low, falling, rising] = [light * (1 - color), light * (1 - color * past), light * (1 - color * (1 - past))];
    const face = ((sector % 6) + 6) % 6;
    data[at] = 255 * [light, falling, low, low, rising, light][face]!;
    data[at + 1] = 255 * [rising, light, light, falling, low, low][face]!;
    data[at + 2] = 255 * [low, low, rising, light, light, falling][face]!;
  }
}
