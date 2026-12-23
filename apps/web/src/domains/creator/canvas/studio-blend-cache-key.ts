/**
 * 합성 모드가 걸린 요소의 캐시를 다시 만들 때를 정하는 글.
 *
 * 요소는 고치면 새 객체가 되므로 객체가 같으면 그림도 같다. 요소 말고 그림을 바꾸는 것은 종류마다 다르다: 획은 종이의 질감과 페이지의 크기, 도형에 맞춰
 * 흐르는 글은 그 도형, 말풍선은 테마, 그림은 타임라인에서 옮긴 자리를 따른다.
 *
 * 히스토리 번호는 넣지 않는다. 넣으면 획을 하나 그을 때마다 페이지의 캐시를 모두 다시 만든다.
 */
import { studioLiveAdjustmentObjectRevision } from "../live/live-adjustment";
import { elBounds } from "../workspace/element-geometry";

import type { El } from "../studio-element-model";
import type { OnionSkinLayer } from "../timeline/frame-animation";

export interface StudioBlendCacheContext {
  readonly composite: string;
  /** 노드 편집으로 옮기는 중인 모양. 이 요소의 것이 아니면 null이다. */
  readonly nodeEditDraft: object | null;
  /** 끄는 중의 미리보기가 몇 번째인지. */
  readonly previewSequence: number | undefined;
  /** 타임라인의 지금 자리에서 그림이 옮겨진 만큼. */
  readonly pose: object | undefined;
  /** Image-only transient children such as onion skin overlays. */
  readonly imagePresentationKey?: string;
  readonly elements: readonly El[];
  readonly paperSurface: object;
  readonly theme: string;
  readonly page: { readonly width: number; readonly height: number };
}

function surroundings(el: El, { pose, elements, paperSurface, theme, page }: StudioBlendCacheContext): string {
  if (el.type === "image") return pose ? JSON.stringify(pose) : "";
  if (el.type === "draw") return `${JSON.stringify(paperSurface)}:${page.width}x${page.height}`;
  if (el.type === "bubble") return theme;
  if (el.type !== "text" || !el.flowShapeId) return "";
  const shape = elements.find(({ id }) => id === el.flowShapeId);
  return shape ? String(studioLiveAdjustmentObjectRevision(shape)) : "none";
}

/** Only onion skin changes invalidate the owning image cache, never unrelated history. */
export function studioOnionSkinCacheKey(layers: readonly OnionSkinLayer[]): string {
  return layers.map(({ frame, opacity, tint }) => `${studioLiveAdjustmentObjectRevision(frame)}:${opacity}:${tint}`).join("|");
}

export function studioBlendCacheKey(el: El, context: StudioBlendCacheContext): string {
  const { composite, nodeEditDraft, previewSequence } = context;
  return [
    el.id, studioLiveAdjustmentObjectRevision(el),
    nodeEditDraft ? studioLiveAdjustmentObjectRevision(nodeEditDraft) : "authoritative",
    composite, previewSequence ?? "authoritative", JSON.stringify(elBounds(el)),
    el.type === "image" ? context.imagePresentationKey ?? "" : "", surroundings(el, context),
  ].join("|");
}
