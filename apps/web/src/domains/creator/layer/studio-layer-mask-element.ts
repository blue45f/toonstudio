import type { El } from "../studio-element-model";

type ImageElement = Extract<El, { type: "image" }>;

/** 요소의 마스크를 그리는 사본의 이름. */
export const studioLayerMaskElementId = (elementId: string): string => `${elementId}__mask`;

/**
 * 이미지의 자기 마스크를 알파 스텐실로 그릴 요소. 마스크 그림은 이미지와 같은 자리에 놓이고 같은 컷으로 잘린다.
 *
 * 필요한 칸만 새로 적는다. 이미지를 펼친 뒤 필터 칸을 하나씩 지우면, 하나만 빠뜨려도 필터가 마스크에 새어 든다. 컷 칸(`noClip`·
 * `frameClipId`)은 옮긴다. 빼면 마스크만 자리로 고른 컷에 잘려, 컷 밖에 두기로 한 이미지까지 함께 사라진다.
 */
export function studioLayerMaskElement(image: ImageElement, maskSrc: string): ImageElement {
  return {
    id: studioLayerMaskElementId(image.id),
    type: "image",
    src: maskSrc,
    x: image.x,
    y: image.y,
    width: image.width,
    height: image.height,
    rotation: image.rotation,
    flipped: image.flipped,
    flippedY: image.flippedY,
    noClip: image.noClip,
    frameClipId: image.frameClipId,
  };
}
