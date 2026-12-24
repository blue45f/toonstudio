import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { hasActiveImageFilters } from "./studio-konva-filter-fields";
import { createStudioScreenPicture, studioImageNodeProps } from "./studio-screen-picture";

import type { ImageEl } from "../studio-element-model";

const listenToNothing = () => () => undefined;
const isAlwaysReady = () => true;

/** 원본을 그대로 그리는 그림인지. 뒤집은 그림과 필터를 거친 그림은 따로 만든 캔버스를 그린다. */
const isPlain = (el: ImageEl): boolean =>
  !el.flipped && !el.flippedY && !el.isAnimatedGif && !el.cornerRadius && !hasActiveImageFilters(el);

/**
 * 그림 노드가 화면에 그릴 그림을 준비한다. `isReady`가 거짓인 동안에는 노드를 두지 않는다.
 *
 * 이미 보인 노드의 그림이 바뀔 때는 기다리지 않는다. 노드를 뺐다가 다시 넣으면 그림이 깜박이고 고르기가 풀린다.
 */
export function useStudioScreenPicture(image: HTMLImageElement | undefined, el: ImageEl): {
  readonly isReady: boolean;
  /** 그림 노드에 펼치는 속성. */
  readonly nodeProps: ReturnType<typeof studioImageNodeProps>;
} {
  const isWhole = !isPlain(el);
  const picture = useMemo(() => (isWhole ? null : createStudioScreenPicture(el.src)), [el.src, isWhole]);
  useEffect(() => { picture?.place(el.width, el.height); }, [picture, el.width, el.height]);
  const isPrepared = useSyncExternalStore(picture?.subscribe ?? listenToNothing, picture?.isReady ?? isAlwaysReady, isAlwaysReady);
  const [hasShown, setHasShown] = useState(false);
  if (image !== undefined && isPrepared && !hasShown) setHasShown(true);
  const nodeProps = useMemo(() => studioImageNodeProps(picture && image ? { image, draw: picture.draw } : undefined), [picture, image]);
  return { isReady: isPrepared || hasShown, nodeProps };
}
