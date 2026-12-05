import { readStudioNewTextStylePatch } from "./studio-text-style-presets";

import type { TextEl } from "../studio-element-model";

export interface StudioLetteringEditTarget {
  readonly id: string;
  readonly pendingText?: TextEl;
}

export function createStudioTextAt(id: string, cx: number, cy: number, fill: string): TextEl {
  const style = readStudioNewTextStylePatch();
  return {
    ...style,
    id,
    type: "text",
    text: "텍스트",
    x: cx - 110,
    y: cy - 24,
    width: 220,
    fontSize: style.fontSize ?? 40,
    fill: style.fill ?? fill,
    rotation: 0,
  };
}
