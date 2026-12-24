import { useLayoutEffect, useRef, useState } from "react";

import { readStudioFilteredPicture, rememberStudioFilteredPicture } from "./studio-raster-picture-store";

export interface StudioFilteredPictureInput {
  /** 필터를 지나기 전의 그림. */
  readonly raw: CanvasImageSource | undefined;
  /** 지금 그림과 필터로 계산한 그림. 아직 계산하는 중이면 없다. */
  readonly filtered: CanvasImageSource | undefined;
  /** 필터를 계산해 보이는 그림인지. 계산에 실패했으면 false. */
  readonly filtering: boolean;
  /** 필터와 크기, 뒤집기. 이것이 같은 채 그림의 픽셀만 바뀌었을 때만 앞 그림을 붙든다. */
  readonly sameLook: string;
  /** 그림의 원본 주소. 새로 생긴 노드가 앞 노드의 결과를 이어받을 때 원본까지 같은지 본다. */
  readonly src?: string;
  /** 미리보기가 아닌 정확한 결과. 노드가 사라질 때 다음 노드에 넘긴다. */
  readonly exact?: HTMLCanvasElement;
  /** 필터 도구나 마스크를 아직 불러오는 중인지. 이때도 이어받은 결과가 있으면 그것을 보인다. */
  readonly preparing?: boolean;
}

/**
 * 화면에 그릴 그림을 고른다. 붓으로 고친 그림이 문서에 들어온 뒤 필터를 다시 계산하는 동안에는 앞에 보이던 그림을 붙든다.
 * 그 사이 원본을 보이면 획을 그을 때마다 필터가 풀린 색이 번쩍인다.
 * 새로 생긴 노드는 같은 원본과 필터로 앞 노드가 계산해 둔 결과를 첫 프레임부터 보인다.
 */
export function useStudioHeldFilteredPicture({
  raw, filtered, filtering, sameLook, src = "", exact, preparing = false,
}: StudioFilteredPictureInput): CanvasImageSource | undefined {
  const last = useRef<{ readonly picture: CanvasImageSource; readonly sameLook: string } | null>(null);
  const [inherited] = useState(() => {
    const picture = readStudioFilteredPicture(src, sameLook);
    return picture ? { picture, sameLook, src } : null;
  });
  const handover = useRef<{ readonly canvas: HTMLCanvasElement; readonly sameLook: string; readonly src: string } | null>(null);
  useLayoutEffect(() => {
    if (!filtering) last.current = null;
    else if (filtered) last.current = { picture: filtered, sameLook };
  }, [filtered, filtering, sameLook]);
  useLayoutEffect(() => {
    handover.current = exact ? { canvas: exact, sameLook, src } : null;
  }, [exact, sameLook, src]);
  // 노드의 정리 단계가 결과 캔버스를 비우기 전에 넘긴다.
  useLayoutEffect(() => () => {
    const settled = handover.current;
    if (settled) rememberStudioFilteredPicture(settled.src, settled.sameLook, settled.canvas);
  }, []);
  if (!raw || (!filtering && !preparing)) return raw;
  if (filtered) return filtered;
  if (filtering && last.current?.sameLook === sameLook) return last.current.picture;
  return inherited?.sameLook === sameLook && inherited.src === src ? inherited.picture : raw;
}
