/** 페이지에 놓인 재단 안내선을 페이지와 함께 바꾼다. */
import { isStudioPrintFrames, type StudioPrintFrame, type StudioPrintFrameBox } from "@toonstudio/contracts/studio-print-frame";

import type { StudioPagePoint } from "../workspace/element-translate";

/** 100분의 1px까지 적는다. -0은 0으로 적는다. */
const round = (value: number): number => Math.round(value * 100) / 100 + 0;

/** 좌우로 뒤집은 페이지의 재단 안내선. 펼침면은 뒤집은 뒤에도 왼쪽 쪽을 먼저 적는다. 없거나 페이지에 적을 수 없으면 undefined다. */
export function mirrorStudioPrintFrames(frames: unknown, canvasWidth: number): readonly StudioPrintFrame[] | undefined {
  if (!isStudioPrintFrames(frames)) return undefined;
  const mirror = (box: StudioPrintFrameBox): StudioPrintFrameBox => ({ ...box, x: round(canvasWidth - box.x - box.width) });
  const mirrored = frames.map(({ trim, bleed, inner }) => ({ trim: mirror(trim), bleed, inner: inner === null ? null : mirror(inner) })).reverse();
  return isStudioPrintFrames(mirrored) ? mirrored : undefined;
}

/**
 * 페이지의 내용을 옮길 때 함께 옮긴 재단 안내선. 상자의 위와 아래를 저마다 옮기므로, 그 사이에 여백을 넣으면 그만큼 길어지고 빼면 짧아진다.
 * 없거나 읽을 수 없는 값이면 undefined다.
 */
export function moveStudioPrintFrames(frames: unknown, map: (point: StudioPagePoint) => StudioPagePoint): readonly StudioPrintFrame[] | undefined {
  if (!isStudioPrintFrames(frames)) return undefined;
  const move = (box: StudioPrintFrameBox): StudioPrintFrameBox => {
    const start = map({ x: box.x, y: box.y }), end = map({ x: box.x + box.width, y: box.y + box.height });
    // 뺀 구간에 통째로 들어 있던 상자는 납작해지므로 크기를 지킨다.
    const [width, height] = [end.x - start.x >= 1 ? end.x - start.x : box.width, end.y - start.y >= 1 ? end.y - start.y : box.height];
    return { x: round(start.x), y: round(start.y), width: round(width), height: round(height) };
  };
  const moved = frames.map(({ trim, bleed, inner }) => ({ trim: move(trim), bleed, inner: inner === null ? null : move(inner) }));
  return isStudioPrintFrames(moved) ? moved : frames;
}
