/**
 * 위에 놓인 것을 바탕에 섞는 방식의 이름.
 *
 * 레이어, 폴더, 브러시, 자동 작업, 실시간 미리보기가 모두 이 목록을 쓴다. 저마다 목록을 적으면 한쪽만 아는 방식이 다른 쪽에서 말없이 보통이 된다.
 * 순서는 레이어의 "혼합 모드" 목록과 같다. 앞의 17개는 캔버스의 `globalCompositeOperation` 이름이고, 나머지는 캔버스에 없어 편집기가 직접 섞는다.
 */
export const STUDIO_BLEND_MODE_IDS = [
  "source-over",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "lighter",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
  "linear-dodge",
  "linear-burn",
  "vivid-light",
  "linear-light",
  "pin-light",
  "hard-mix",
  "darker-color",
  "lighter-color",
  "subtract",
  "divide",
  // 위에 놓인 것의 색은 쓰지 않고, 칠한 자리에 보이는 아래 색을 뒤집는다.
  "invert",
] as const;

export type StudioBlendModeId = (typeof STUDIO_BLEND_MODE_IDS)[number];

const IDS: ReadonlySet<unknown> = new Set(STUDIO_BLEND_MODE_IDS);

/** 목록에 있는 방식인지. 저장본과 실시간 변경처럼 밖에서 온 값을 받을 때 쓴다. */
export function isStudioBlendModeId(value: unknown): value is StudioBlendModeId {
  return IDS.has(value);
}
