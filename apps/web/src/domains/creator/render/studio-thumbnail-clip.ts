/** 목록용 썸네일에서 컷 안에 든 그림을 캔버스와 같은 기준으로 고르고, 컷 모양으로 자른다. */
import { isStudioFrameClipHidden, isValidStudioFrameClip, studioFrameClip } from "@toonstudio/studio-project-model/frame-clip";

import { createStudioPanelResolver } from "../workspace/element-geometry";

import { round2 } from "./studio-thumbnail-transform";

import type { El, FrameEl } from "../studio-element-model";
import type { ThumbElement, ThumbNode } from "../studio-page-thumbs";

export interface ThumbClip {
  readonly frameId: string;
  /** 페이지 좌표의 컷 모양. */
  readonly d: string;
}

function panelShape({ x, y, width, height, points }: FrameEl): string | null {
  const frame = { x, y, width, height, ...(points && points.length >= 6 ? { points } : {}) };
  if (!isValidStudioFrameClip(frame)) return null;
  const clip = studioFrameClip(frame);
  const corners = clip.points ?? [x, y, x + width, y, x + width, y + height, x, y + height];
  return corners.reduce((d, value, index) => `${d}${index === 0 ? "M " : index % 2 ? " " : " L "}${round2(value)}`, "").concat(" Z");
}

export function createThumbClips(elements: readonly ThumbElement[]) {
  const drawn = elements as unknown as readonly El[];
  const frames = drawn.filter((el): el is FrameEl => el.type === "frame");
  const panelOf = createStudioPanelResolver(drawn);
  const clips = new Map<string, ThumbClip | undefined>();
  return {
    /** 숨긴 컷에 연결한 그림인지. 캔버스는 컷과 함께 숨긴다. */
    isHidden: (el: ThumbElement) => isStudioFrameClipHidden(el as unknown as El, frames),
    clipOf(el: ThumbElement): ThumbClip | undefined {
      if (el.noClip || (el.type === "draw" && !Array.isArray(el.points))) return undefined;
      const panel = panelOf(el as unknown as El);
      if (!panel) return undefined;
      if (!clips.has(panel.id)) {
        const d = panelShape(panel);
        clips.set(panel.id, d === null ? undefined : { frameId: panel.id, d });
      }
      return clips.get(panel.id);
    },
  };
}

/** 노드들이 쓰는 컷 모양. 컷마다 하나씩이다. */
export function thumbClipsOf(nodes: readonly ThumbNode[]): readonly ThumbClip[] {
  return [...new Map(nodes.flatMap(({ clip }) => (clip ? [[clip.frameId, clip] as const] : []))).values()];
}

/** SVG 글로 적는 썸네일. 컷 모양을 먼저 적고, 컷 안의 노드를 그 모양으로 감싼다. */
export function serializeClippedThumbNodes(nodes: readonly ThumbNode[], serialize: (node: ThumbNode) => string): string {
  const clips = thumbClipsOf(nodes);
  const ids = new Map(clips.map(({ frameId }, index) => [frameId, `thumb-clip-${index}`]));
  const defs = clips.map(({ frameId, d }) => `<clipPath id="${ids.get(frameId)}"><path d="${d}"/></clipPath>`).join("");
  return `${defs && `<defs>${defs}</defs>`}${nodes.map((node) => (node.clip ? `<g clip-path="url(#${ids.get(node.clip.frameId)})">${serialize(node)}</g>` : serialize(node))).join("")}`;
}
