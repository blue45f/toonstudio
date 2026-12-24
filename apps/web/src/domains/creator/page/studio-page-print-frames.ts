/** 페이지에 놓인 재단 안내선을 페이지와 함께 바꾼다. */
import { isStudioPrintFrames, type StudioPrintFrame, type StudioPrintFrameBox } from "@toonstudio/contracts/studio-print-frame";

/** 100분의 1px까지 적는다. -0은 0으로 적는다. */
const round = (value: number): number => Math.round(value * 100) / 100 + 0;

/** 좌우로 뒤집은 페이지의 재단 안내선. 펼침면은 뒤집은 뒤에도 왼쪽 쪽을 먼저 적는다. 없거나 페이지에 적을 수 없으면 undefined다. */
export function mirrorStudioPrintFrames(frames: unknown, canvasWidth: number): readonly StudioPrintFrame[] | undefined {
  if (!isStudioPrintFrames(frames)) return undefined;
  const mirror = (box: StudioPrintFrameBox): StudioPrintFrameBox => ({ ...box, x: round(canvasWidth - box.x - box.width) });
  const mirrored = frames.map(({ trim, bleed, inner }) => ({ trim: mirror(trim), bleed, inner: inner === null ? null : mirror(inner) })).reverse();
  return isStudioPrintFrames(mirrored) ? mirrored : undefined;
}
