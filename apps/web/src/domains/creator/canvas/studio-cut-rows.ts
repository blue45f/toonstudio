import { STUDIO_CANVAS_MAX_HEIGHT } from "@toonstudio/contracts/studio-authoring-geometry";
import { unnamedFrameLabel } from "../comic/studio-frame-folder-name";
import { createFrameFolderGroupForNewFrame } from "../studio-frame-folder";
import { uid } from "../workspace/studio-id";

import type { LayerGroup } from "../layer/layers";
import type { El, FrameEl } from "../studio-element-model";

export interface StudioCutCountRequest {
  readonly pageId: string;
  readonly frameIds: readonly string[];
  readonly target: number;
}

/** 위에서 아래, 같은 높이는 왼쪽부터 센다. 첫 묶음보다 뒤 묶음에 남는 컷을 넣는다. */
export function cutRowIds(frames: readonly FrameEl[]): string[] {
  return frames.toSorted((a, b) => a.y - b.y || a.x - b.x).map(frame => frame.id);
}

export function cutMergeRanges(current: number, target: number) {
  if (!Number.isSafeInteger(target) || target < 1 || target >= current) return [];
  return Array.from({ length: target }, (_, i) => ({
    start: Math.floor(i * current / target), end: Math.floor((i + 1) * current / target) - 1,
  })).filter(({ start, end }) => end > start);
}

const margin = 24;

/** 한 컷씩 넣을 때와 여러 컷을 한꺼번에 넣을 때 같은 여백과 높이를 쓴다. */
export function studioCutRows(elements: readonly El[]) {
  const frames = elements.filter((e): e is FrameEl => e.type === "frame");
  const bottom = frames.reduce<FrameEl | null>(
    (best, frame) => (!best || frame.y + frame.height > best.y + best.height ? frame : best), null,
  );
  const height = Math.min(480, Math.max(220, Math.round(bottom?.height ?? 360)));
  const top = bottom ? bottom.y + bottom.height + margin : margin;
  const stride = height + margin;
  const available = Math.max(0, Math.floor((STUDIO_CANVAS_MAX_HEIGHT - top) / stride));
  return { frames, height, top, stride, available };
}

export function appendStudioCutRows(elements: readonly El[], groups: readonly LayerGroup[], canvasW: number, canvasH: number, count: number) {
  const { top, height, stride } = studioCutRows(elements);
  const added: FrameEl[] = [];
  const nextGroups = [...groups];
  for (let i = 0; i < count; i++) {
    added.push({ id: uid(), type: "frame", x: margin, y: top + i * stride, width: Math.max(1, canvasW - margin * 2), height });
    const folder = createFrameFolderGroupForNewFrame({ frameLabel: unnamedFrameLabel(), groupId: uid() });
    if (folder) nextGroups.push(folder);
  }
  return {
    added,
    patch: {
      elements: [...elements, ...added], groups: nextGroups,
      // 끌어 놓은 컷의 위치는 소수일 수 있다. 대지 높이는 정수로 올린다.
      canvasH: Math.ceil(Math.max(canvasH, top + stride * count)),
    },
  };
}
