import { useLayoutEffect, useRef } from "react";

export interface StudioFilteredPictureInput {
  /** 필터를 지나기 전의 그림. */
  readonly raw: CanvasImageSource | undefined;
  /** 지금 그림과 필터로 계산한 그림. 아직 계산하는 중이면 없다. */
  readonly filtered: CanvasImageSource | undefined;
  /** 필터를 계산해 보이는 그림인지. 계산에 실패했으면 false. */
  readonly filtering: boolean;
  /** 필터와 크기, 뒤집기. 이것이 같은 채 그림의 픽셀만 바뀌었을 때만 앞 그림을 붙든다. */
  readonly sameLook: string;
}

/**
 * 화면에 그릴 그림을 고른다. 붓으로 고친 그림이 문서에 들어온 뒤 필터를 다시 계산하는 동안에는 앞에 보이던 그림을 붙든다.
 * 그 사이 원본을 보이면 획을 그을 때마다 필터가 풀린 색이 번쩍인다.
 */
export function useStudioHeldFilteredPicture({ raw, filtered, filtering, sameLook }: StudioFilteredPictureInput): CanvasImageSource | undefined {
  const last = useRef<{ readonly picture: CanvasImageSource; readonly sameLook: string } | null>(null);
  useLayoutEffect(() => {
    if (!filtering) last.current = null;
    else if (filtered) last.current = { picture: filtered, sameLook };
  }, [filtered, filtering, sameLook]);
  if (!raw || !filtering) return raw;
  return filtered ?? (last.current?.sameLook === sameLook ? last.current.picture : raw);
}
