import { isValidStudioFrameClip, studioFrameClipBounds } from "@toonstudio/studio-project-model/frame-clip";

import type { El, FrameEl } from "../studio-element-model";

/** 새 3D 배경을 넣을 컷의 안쪽을 감싸는 네모(문서 px). 사선 컷도 이 네모로 찍고, 남는 곳은 컷이 자른다. */
export interface StudioBg3dTargetCut {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function studioBg3dTargetCut(selected: El | null | undefined): StudioBg3dTargetCut | undefined {
  if (selected?.type !== "frame") return undefined;
  const { x, y, width, height, points } = selected satisfies FrameEl;
  const clip = { x, y, width, height, ...(points?.length ? { points: points.map((value, index) => value + (index % 2 ? y : x)) } : {}) };
  return isValidStudioFrameClip(clip) ? studioFrameClipBounds(clip) : undefined;
}
