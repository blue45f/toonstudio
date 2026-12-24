import { useEffect, useLayoutEffect, useState } from "react";

import {
  clearStudioRasterPictureStore,
  forgetStudioDecodedPicture,
  isStudioRasterPictureReusable,
  isStudioRasterSourceFixed,
  isStudioRasterSourceLeased,
  readStudioDecodedPicture,
  rememberStudioDecodedPicture,
  retainStudioPendingPicture,
  studioRasterPictureStoreEpoch,
  touchStudioDecodedPicture,
} from "./studio-raster-picture-store";

export interface LoadedImageState {
  readonly image: HTMLImageElement;
  readonly src: string;
}

function keptState(src: string, reusable: boolean): LoadedImageState | undefined {
  const image = reusable ? readStudioDecodedPicture(src) : undefined;
  return image ? { image, src } : undefined;
}

/** 원본을 풀어 돌려준다. 조금 전에 푼 그림이면 첫 렌더부터 있고, 움직이는 GIF와 OPFS 원본은 늘 새로 읽는다. */
export function useStudioDecodedRasterImage(src: string, isAnimatedGif: boolean): LoadedImageState | undefined {
  const reusable = !isAnimatedGif && isStudioRasterPictureReusable(src);
  const [loadedImage, setLoadedImage] = useState<LoadedImageState | undefined>(() => keptState(src, reusable));

  // 같은 노드의 원본만 바뀌었을 때도 갖고 있는 그림이면 화면에 그려지기 전에 넣는다.
  useLayoutEffect(() => {
    const kept = keptState(src, reusable);
    if (kept) setLoadedImage((current) => current?.src === src && current.image === kept.image ? current : kept);
  }, [reusable, src]);

  useEffect(() => {
    const stored = keptState(src, reusable);
    if (stored) {
      touchStudioDecodedPicture(src);
      // 위 layout effect 뒤에 다른 노드의 읽기가 끝나 담겼을 수 있다. 여기서 넣지 않으면 다시 읽지도 않아 계속 빈다.
      setLoadedImage((current) => current?.src === src && current.image === stored.image ? current : stored);
      // 내용이 바뀔 수 있는 주소는 갖고 있던 그림을 보이는 동안 다시 읽어 바꾼다. 읽지 못하면 지운다.
      if (isStudioRasterSourceFixed(src)) return;
    }
    const im = new globalThis.Image();
    const epoch = studioRasterPictureStoreEpoch();
    let active = true;
    let settled = false;
    let kept = false;
    let releaseResolvedSource: (() => void) | null = null;
    const keep = () => {
      if (reusable && epoch === studioRasterPictureStoreEpoch()) kept = rememberStudioDecodedPicture(src, im);
    };
    im.onload = () => {
      settled = true;
      if (!active) return;
      keep();
      setLoadedImage({ image: im, src });
    };
    im.onerror = () => {
      settled = true;
      if (!active) return;
      if (reusable) forgetStudioDecodedPicture(src);
      // 다시 읽기에 실패하면 앞 그림을 남기지 않는다. 다른 src의 늦은 error는 지금 그림을 지우지 않는다.
      setLoadedImage((current) => current?.src === src ? undefined : current);
    };
    // OPFS와 벡터 원본은 검증된 임대로만 읽는다. 읽기 한도와 Blob URL의 수명은 임대가 맡는다.
    const leased = isStudioRasterSourceLeased(src);
    if (leased) {
      void import("./studio-raster-source-lease")
        .then(({ acquireStudioRasterSourceLease }) =>
          acquireStudioRasterSourceLease(src, {
            consumer: "studio-konva-image-node",
          }))
        .then((lease) => {
          if (!active) {
            lease.release();
            return;
          }
          if (lease.kind !== "linked-3d-cas" && lease.kind !== "procedural-svg") {
            lease.release();
            im.onerror?.(new Event("error"));
            return;
          }
          releaseResolvedSource = lease.release;
          im.src = lease.src;
        })
        .catch(() => {
          if (active) im.onerror?.(new Event("error"));
        });
    } else {
      // 대입과 함께 끝날 수 있어 처리기를 먼저 붙였다.
      im.src = src;
    }
    return () => {
      active = false;
      im.onload = null;
      im.onerror = null;
      setLoadedImage((current) => current?.src === src ? undefined : current);
      const cancelSource = () => {
        try {
          im.removeAttribute("src");
        } catch {
          // DOM이 아닌 Image에는 속성이 없을 수 있다.
        }
      };
      if (reusable && !leased && !settled && epoch === studioRasterPictureStoreEpoch()) {
        // GPU 표면이 먼저 페이지를 넘겨받으면 최근 읽기를 이어가되, 보관 한도와 화면 수명에 묶는다.
        let continuing = true;
        const finish = () => {
          im.onload = null;
          im.onerror = null;
          continuing = false;
          releasePending();
        };
        const releasePending = retainStudioPendingPicture(src, () => {
          finish();
          cancelSource();
        });
        im.onload = () => {
          if (!continuing) return;
          finish();
          keep();
          if (!kept) cancelSource();
        };
        im.onerror = () => {
          if (!continuing) return;
          finish();
          forgetStudioDecodedPicture(src);
          cancelSource();
        };
        return;
      }
      if (!kept) cancelSource();
      releaseResolvedSource?.();
    };
  }, [reusable, src]);

  return loadedImage;
}

/** 캔버스 화면이 사라지면 보관한 그림도 놓는다. */
export function useStudioRasterPictureStoreLifetime(): void {
  useEffect(() => clearStudioRasterPictureStore, []);
}
